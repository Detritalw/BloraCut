// Persisted clip speed/base-color inspector. UI selection is ephemeral; project
// edits go through the single mutation queue and revision-bearing operations.
import { $ } from '../lib/query.js';
import { esc } from '../lib/html.js';
import {
  COLOR_KEYS, SPEED_CONTROL, basicColorToCssFilter, buildColorOperation,
  buildSpeedOperation, readBasicColor,
} from '../lib/speed-color.js';

const COLOR_INPUTS = {
  brightness: '#clipBrightness', contrast: '#clipContrast', saturation: '#clipSaturation',
  temperature: '#clipTemperature', sharpen: '#clipSharpen',
};
const COLOR_OUTPUTS = {
  brightness: '#clipBrightnessValue', contrast: '#clipContrastValue', saturation: '#clipSaturationValue',
  temperature: '#clipTemperatureValue', sharpen: '#clipSharpenValue',
};

export function mountClipSettings({ api, getProject, setProject, mutateProject, report, openProject, previewController, selection, onSelectionChanged }) {
  const select = $('#clipInspectorTarget');
  let selectedClipId = selection?.clipId ?? null;

  function allClips(project = getProject()) {
    return (project?.timeline?.tracks ?? []).flatMap((track) => track.clips.map((clip) => ({ clip, track })));
  }

  function selectedClip() {
    return allClips().find(({ clip }) => clip.clipId === selectedClipId)?.clip ?? null;
  }

  function setSelection(clipId) {
    selectedClipId = clipId || null;
    if (selection) selection.clipId = selectedClipId;
  }

  function durationText(clip) {
    if (!Number.isFinite(clip.sourceOutSec)) return '时长未知';
    const duration = (clip.sourceOutSec - clip.sourceInSec) / (clip.speed?.rate ?? 1);
    return `${clip.sourceInSec.toFixed(2)}s → ${clip.sourceOutSec.toFixed(2)}s · 输出 ${duration.toFixed(2)}s`;
  }

  function renderDigits() {
    for (const key of COLOR_KEYS) {
      const input = $(COLOR_INPUTS[key]);
      const output = $(COLOR_OUTPUTS[key]);
      if (output) output.textContent = Number(input?.value ?? 0).toFixed(2);
    }
    const speed = Number($('#clipSpeed')?.value ?? 1);
    $('#clipSpeedValue').textContent = `${speed.toFixed(2)}×`;
  }

  function render() {
    const project = getProject();
    const clips = allClips(project);
    if (!clips.some(({ clip }) => clip.clipId === selectedClipId)) setSelection(clips[0]?.clip.clipId ?? null);
    select.innerHTML = ['<option value="">选择时间线片段</option>', ...clips.map(({ clip, track }) => {
      const asset = project?.assets.find((item) => item.assetId === clip.assetId);
      return `<option value="${esc(clip.clipId)}">${esc(track.name)} · ${esc(asset?.displayName ?? clip.assetId)}</option>`;
    })].join('');
    select.value = selectedClipId ?? '';
    const clip = selectedClip();
    if (!clip) {
      $('#clipInspectorSummary').textContent = '点击时间线片段或在此选择。';
      return;
    }
    $('#clipSpeed').value = String(clip.speed?.rate ?? 1);
    const color = readBasicColor(clip.effects);
    for (const key of COLOR_KEYS) $(COLOR_INPUTS[key]).value = String(color[key]);
    renderDigits();
    $('#clipInspectorSummary').textContent = `已选片段 · ${durationText(clip)}`;
    if (previewController.currentClip()?.clipId === clip.clipId) {
      previewController.setFilter(basicColorToCssFilter(color));
    }
  }

  function readColorInputs() {
    return Object.fromEntries(COLOR_KEYS.map((key) => [key, Number($(COLOR_INPUTS[key]).value)]));
  }

  function previewDraftColor() {
    renderDigits();
    previewController.setFilter(basicColorToCssFilter(readColorInputs()));
    $('#clipInspectorSummary').textContent = '草稿预览（未保存）';
  }

  async function submit(buildOperation) {
    return mutateProject(async (activeProject) => {
      try {
        const { project } = await api(`/api/projects/${activeProject.projectId}/operations`, {
          method: 'POST',
          body: JSON.stringify({ baseRevision: activeProject.revision, operation: buildOperation() }),
        });
        setProject(project);
        $('#saveStatus').textContent = '变速/调色已保存';
        return project;
      } catch (error) {
        if (error.code === 'REVISION_CONFLICT') {
          await openProject(activeProject.projectId);
          report(new Error('项目版本已变化，已为你刷新到最新版本；请重试刚才的操作。'));
          return null;
        }
        throw error;
      }
    });
  }

  async function applySpeed() {
    const clip = selectedClip();
    if (!clip) return report(new Error('请先选择时间线片段。'));
    const rate = Number($('#clipSpeed').value);
    if (!Number.isFinite(rate) || rate < SPEED_CONTROL.min || rate > SPEED_CONTROL.max) return report(new Error('倍率必须在 0.25×–4× 之间。'));
    await submit(() => buildSpeedOperation(clip.clipId, rate));
    render();
  }

  async function resetSpeed() {
    $('#clipSpeed').value = String(SPEED_CONTROL.default);
    renderDigits();
    await applySpeed();
  }

  async function applyColor() {
    const clip = selectedClip();
    if (!clip) return report(new Error('请先选择时间线片段。'));
    await submit(() => buildColorOperation(clip.clipId, readColorInputs()));
    render();
  }

  async function resetColor() {
    const clip = selectedClip();
    if (!clip) return report(new Error('请先选择时间线片段。'));
    await submit(() => ({ op: 'effect.remove', clipId: clip.clipId, effectId: 'basic-color' }));
    render();
  }

  function selectClip(clipId) {
    if (!allClips().some(({ clip }) => clip.clipId === clipId)) return;
    setSelection(clipId);
    render();
    onSelectionChanged?.();
  }

  select.addEventListener('change', () => {
    selectClip(select.value);
    const clip = selectedClip();
    if (clip) previewController.seek(clip.timelineStartSec);
  });
  $('#clipSpeed').addEventListener('input', renderDigits);
  for (const key of COLOR_KEYS) $(COLOR_INPUTS[key]).addEventListener('input', previewDraftColor);
  $('#applyClipSpeed').addEventListener('click', applySpeed);
  $('#resetClipSpeed').addEventListener('click', resetSpeed);
  $('#applyClipColor').addEventListener('click', applyColor);
  $('#resetClipColor').addEventListener('click', resetColor);

  return { render, selectClip, applySpeed, resetSpeed, applyColor, resetColor, getSelectedClipId: () => selectedClipId };
}