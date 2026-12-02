// BGM track editor. Reads current Project through injected callbacks and
// persists only through shared timeline operations (audio.music.set,
// audio.original.set, clip.remove).
import { $ } from '../lib/query.js';
import { decodeWaveformPeaks, renderWaveformSvg } from './waveform.js';

export function findBgmTrack(project) {
  return (project?.timeline?.tracks ?? []).find((track) => track.kind === 'audio' && track.name === '配乐') ?? null;
}

export function findBgmClip(project) {
  return findBgmTrack(project)?.clips?.[0] ?? null;
}

export function findVideoTrack(project) {
  return (project?.timeline?.tracks ?? []).find((track) => track.kind === 'video') ?? null;
}

export function readMusicDraft(values) {
  const assetId = typeof values.assetId === 'string' ? values.assetId : '';
  if (!assetId) return { ok: false, message: '请选择一个已导入的音频素材。' };
  const sourceInSec = toNumber(values.sourceInSec);
  const sourceOutSec = toNumber(values.sourceOutSec);
  const timelineStartSec = toNumber(values.timelineStartSec);
  const volume = toNumber(values.volume);
  const fadeInSec = toNumber(values.fadeInSec);
  const fadeOutSec = toNumber(values.fadeOutSec);
  const loop = values.loop === true;
  const loopDurationSec = toNumber(values.loopDurationSec);
  if (![sourceInSec, sourceOutSec, timelineStartSec, volume, fadeInSec, fadeOutSec].every(Number.isFinite)) {
    return { ok: false, message: '配乐时间、音量与淡入淡出必须是有限数字。' };
  }
  if (sourceInSec < 0 || sourceOutSec <= sourceInSec || timelineStartSec < 0) return { ok: false, message: '源入点/出点或时间线起点无效。' };
  if (volume < 0 || volume > 1) return { ok: false, message: '音量必须在 0 到 1 之间。' };
  if (fadeInSec < 0 || fadeOutSec < 0) return { ok: false, message: '淡入淡出不能为负数。' };
  if (loop && (!Number.isFinite(loopDurationSec) || loopDurationSec <= 0)) return { ok: false, message: '循环片段需要正的循环时长。' };
  const duration = loop ? loopDurationSec : sourceOutSec - sourceInSec;
  if (fadeInSec + fadeOutSec > duration) return { ok: false, message: '淡入与淡出之和不能超过片段时长。' };
  return {
    ok: true,
    draft: { assetId, sourceInSec, sourceOutSec, timelineStartSec, volume, fadeInSec, fadeOutSec, loop, ...(loop ? { loopDurationSec } : {}) },
  };
}

export function readOriginalAudio(values) {
  const gain = toNumber(values.gain);
  if (!Number.isFinite(gain) || gain < 0 || gain > 1) return { ok: false, message: '原声音量必须在 0 到 1 之间。' };
  if (values.muted !== undefined && typeof values.muted !== 'boolean') return { ok: false, message: '原声静音状态必须是布尔值。' };
  return { ok: true, gain, muted: values.muted === true };
}

function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return Number.NaN;
}

export function createAudioTrackEditor({ api, getProject, setProject, mutateProject, openProject, report, previewController, bgmPreview, decodePeaks = decodeWaveformPeaks }) {
  let waveformRequest = 0;
  let lastWaveformUrl = '';
  let lastProjectId = null;

  function readMusicForm() {
    return readMusicDraft({
      assetId: $('#bgmAsset').value,
      sourceInSec: $('#bgmSourceIn').value,
      sourceOutSec: $('#bgmSourceOut').value,
      timelineStartSec: $('#bgmTimelineStart').value,
      volume: $('#bgmVolume').value,
      fadeInSec: $('#bgmFadeIn').value,
      fadeOutSec: $('#bgmFadeOut').value,
      loop: $('#bgmLoop').checked,
      loopDurationSec: $('#bgmLoopDuration').value,
    });
  }

  function renderMusicFields(clip) {
    const value = clip ?? { assetId: '', sourceInSec: 0, sourceOutSec: 10, timelineStartSec: 0, volume: 0.6, fadeInSec: 1, fadeOutSec: 1, loop: false, loopDurationSec: 12 };
    $('#bgmAsset').value = value.assetId ?? '';
    $('#bgmSourceIn').value = String(value.sourceInSec ?? 0);
    $('#bgmSourceOut').value = String(value.sourceOutSec ?? 10);
    $('#bgmTimelineStart').value = String(value.timelineStartSec ?? 0);
    $('#bgmVolume').value = String(value.volume ?? 0.6);
    $('#bgmFadeIn').value = String(value.fadeInSec ?? 0);
    $('#bgmFadeOut').value = String(value.fadeOutSec ?? 0);
    $('#bgmLoop').checked = value.loop === true;
    $('#bgmLoopDuration').value = String(value.loopDurationSec ?? 12);
    updateLoopState();
  }

  function updateLoopState() {
    $('#bgmLoopDuration').disabled = !$('#bgmLoop').checked;
  }

  function render() {
    const project = getProject();
    if (!project) return;
    const projectChanged = project.projectId !== lastProjectId;
    lastProjectId = project.projectId;
    const clip = findBgmClip(project);
    const videoTrack = findVideoTrack(project);
    if (clip) renderMusicFields(clip);
    else if (projectChanged) renderMusicFields(null);
    const gain = videoTrack?.originalAudioGain ?? 1;
    const muted = videoTrack?.originalAudioMuted === true;
    $('#originalAudioGain').value = String(gain);
    $('#originalAudioMuted').checked = muted;
    const asset = clip ? project.assets.find((item) => item.assetId === clip.assetId) : null;
    $('#bgmStatus').textContent = clip
      ? `已保存：${asset?.displayName ?? clip.assetId} · ${clip.sourceInSec}s–${clip.sourceOutSec}s · 音量 ${clip.volume}${clip.loop ? ' · 循环' : ''}`
      : '未配置配乐；保存后写入统一时间线 operation。';
    syncWaveform();
  }

  function syncWaveform() {
    const project = getProject();
    const assetId = $('#bgmAsset').value;
    if (!project || !assetId) {
      lastWaveformUrl = '';
      $('#bgmWaveform').innerHTML = renderWaveformSvg([0]);
      $('#bgmWaveformStatus').textContent = '选择已导入音频后显示波形。';
      return;
    }
    const asset = project.assets.find((item) => item.assetId === assetId);
    if (!asset?.storageName) {
      lastWaveformUrl = '';
      $('#bgmWaveform').innerHTML = renderWaveformSvg([0]);
      $('#bgmWaveformStatus').textContent = '该素材只有元数据，无法生成波形。';
      return;
    }
    const url = `/api/projects/${encodeURIComponent(project.projectId)}/assets/${encodeURIComponent(assetId)}/media`;
    if (url === lastWaveformUrl) return;
    lastWaveformUrl = url;
    const request = ++waveformRequest;
    $('#bgmWaveform').innerHTML = renderWaveformSvg([0]);
    $('#bgmWaveformStatus').textContent = '正在生成波形…';
    decodePeaks(url).then((peaks) => {
      if (request !== waveformRequest) return;
      $('#bgmWaveform').innerHTML = renderWaveformSvg(peaks);
      $('#bgmWaveformStatus').textContent = '';
    }).catch((error) => {
      if (request !== waveformRequest) return;
      lastWaveformUrl = '';
      $('#bgmWaveformStatus').textContent = `波形预览不可用：${error.message}`;
    });
  }

  async function submitMusic(project, draft) {
    try {
      const { project: updated } = await api(`/api/projects/${encodeURIComponent(project.projectId)}/operations`, {
        method: 'POST',
        body: JSON.stringify({ baseRevision: project.revision, operation: { op: 'audio.music.set', ...draft } }),
      });
      setProject(updated);
      return updated;
    } catch (error) {
      if (error.code === 'REVISION_CONFLICT') {
        await openProject(project.projectId);
        report(new Error('项目版本已变化，已刷新到最新版本；请重试保存配乐。'));
        return null;
      }
      throw error;
    }
  }

  async function saveMusic() {
    const parsed = readMusicForm();
    if (!parsed.ok) return report(new Error(parsed.message));
    return mutateProject(async (project) => submitMusic(project, parsed.draft));
  }

  async function saveOriginalAudio() {
    const parsed = readOriginalAudio({ gain: $('#originalAudioGain').value, muted: $('#originalAudioMuted').checked });
    if (!parsed.ok) return report(new Error(parsed.message));
    return mutateProject(async (project) => {
      const track = findVideoTrack(project);
      if (!track) { report(new Error('请先添加视频轨并放入片段，再设置原声音量。')); return null; }
      try {
        const { project: updated } = await api(`/api/projects/${encodeURIComponent(project.projectId)}/operations`, {
          method: 'POST',
          body: JSON.stringify({ baseRevision: project.revision, operation: { op: 'audio.original.set', trackId: track.trackId, gain: parsed.gain, muted: parsed.muted } }),
        });
        setProject(updated);
        previewController.setOriginalAudio({ gain: parsed.gain, muted: parsed.muted });
        return updated;
      } catch (error) {
        if (error.code === 'REVISION_CONFLICT') {
          await openProject(project.projectId);
          report(new Error('项目版本已变化，已刷新到最新版本；请重试原声设置。'));
          return null;
        }
        throw error;
      }
    });
  }

  async function removeMusic() {
    const project = getProject();
    const clip = findBgmClip(project);
    if (!clip) return report(new Error('当前项目没有已保存的配乐。'));
    if (!window.confirm('从时间线移除配乐片段？')) return null;
    return mutateProject(async (activeProject) => {
      try {
        const { project: updated } = await api(`/api/projects/${encodeURIComponent(activeProject.projectId)}/operations`, {
          method: 'POST',
          body: JSON.stringify({ baseRevision: activeProject.revision, operation: { op: 'clip.remove', clipId: clip.clipId } }),
        });
        lastProjectId = null;
        setProject(updated);
        return updated;
      } catch (error) {
        if (error.code === 'REVISION_CONFLICT') {
          await openProject(activeProject.projectId);
          report(new Error('项目版本已变化，已刷新到最新版本；请重试移除配乐。'));
          return null;
        }
        throw error;
      }
    });
  }

  async function startAudition() {
    const project = getProject();
    const clip = findBgmClip(project);
    if (!project || !clip) return report(new Error('请先把配乐保存到时间线，再开始同步试听。'));
    const asset = project.assets.find((item) => item.assetId === clip.assetId);
    if (!asset?.storageName) return report(new Error('配乐素材文件不可用，无法试听。'));
    const result = await bgmPreview.start({
      mediaUrl: `/api/projects/${encodeURIComponent(project.projectId)}/assets/${encodeURIComponent(clip.assetId)}/media`,
      musicClip: clip,
      clock: () => previewController.currentTime(),
    });
    if (!result.ok && result.error === 'INVALID_CLIP') report(new Error('配乐参数无效，无法试听。'));
  }

  $('#applyBgm').addEventListener('click', () => saveMusic().catch(report));
  $('#applyOriginalAudio').addEventListener('click', () => saveOriginalAudio().catch(report));
  $('#startBgmAudition').addEventListener('click', () => startAudition().catch(report));
  $('#stopBgmAudition').addEventListener('click', () => bgmPreview.stop());
  $('#removeBgm').addEventListener('click', () => removeMusic().catch(report));
  $('#bgmLoop').addEventListener('change', updateLoopState);
  $('#bgmAsset').addEventListener('change', () => { lastWaveformUrl = ''; syncWaveform(); });

  return { render, saveMusic, saveOriginalAudio, removeMusic, startAudition };
}