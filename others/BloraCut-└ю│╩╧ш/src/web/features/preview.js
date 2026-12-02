// Preview panel (module-map: Web features/preview).
// Owns preview-only state (CSS filter, BGM audition); never persists it.
import { $ } from '../lib/query.js';

export function mountPreviewPanel({ api, getProject, report, previewController, bgmPreview, timelineVideo }) {
  const PLACEHOLDER = '<strong>预览画布</strong>选择时间线视频片段后可播放。';
  timelineVideo.addEventListener('pause', () => bgmPreview.pause());
  timelineVideo.addEventListener('play', () => bgmPreview.resume());
  timelineVideo.addEventListener('seeked', () => bgmPreview.seek());

  function resetPreview({ keepPlaceholder = false } = {}) {
    previewController.stop();
    bgmPreview.stop();
    timelineVideo.style.filter = '';
    timelineVideo.classList.remove('active');
    $('#previewPlaceholder').hidden = false;
    if (!keepPlaceholder) $('#previewPlaceholder').innerHTML = PLACEHOLDER;
  }

  function previewAsset(assetId) {
    const activeProject = getProject();
    const asset = activeProject?.assets.find((item) => item.assetId === assetId);
    if (!asset?.storageName) return report(new Error('此素材只有元数据，未上传媒体文件。'));
    previewController.stop();
    bgmPreview.stop();
    timelineVideo.style.filter = '';
    timelineVideo.classList.add('active');
    $('#previewPlaceholder').hidden = true;
    timelineVideo.src = `/api/projects/${encodeURIComponent(activeProject.projectId)}/assets/${encodeURIComponent(assetId)}/media`;
    timelineVideo.load();
    timelineVideo.onloadedmetadata = () => { $('#previewState').textContent = '单素材试听（非时间线播放）'; };
    timelineVideo.onerror = () => report(new Error('浏览器无法解码该格式，请尝试 H.264/AAC MP4 或查看浏览器支持。'));
  }

  async function playTimeline() {
    const activeProject = getProject();
    if (!activeProject) return report(new Error('请先选择项目'));
    const result = await previewController.play(activeProject);
    if (result.ok) {
      timelineVideo.classList.add('active');
      $('#previewPlaceholder').hidden = true;
      $('#playheadSeek').disabled = false;
      $('#playheadSeek').max = String(result.durationSec);
    }
  }

  async function applyColorDraft() {
    try {
      const color = { brightness: Number($('#previewBrightness').value), contrast: Number($('#previewContrast').value), saturation: Number($('#previewSaturation').value), temperature: 0 };
      const response = await api('/api/prototypes/normalizeColorDraft', { method: 'POST', body: JSON.stringify({ args: [color, { brightness: { min: .5, max: 1.5, default: 1 }, contrast: { min: .5, max: 1.5, default: 1 }, saturation: { min: 0, max: 2, default: 1 }, temperature: { min: -1, max: 1, default: 0 } }] }) });
      if (!response.result.ok) return report(new Error('调色参数无效'));
      previewController.setFilter(`brightness(${response.result.values.brightness}) contrast(${response.result.values.contrast}) saturate(${response.result.values.saturation})`);
      $('#previewState').textContent = '浏览器临时滤镜（不保存/不导出）';
    } catch (error) { report(error); }
  }

  async function startBgm() {
    const activeProject = getProject();
    if (!activeProject) return report(new Error('请先选择项目'));
    const asset = activeProject.assets.find((item) => item.assetId === $('#bgmAsset').value);
    if (!asset?.storageName || asset.kind !== 'audio') return report(new Error('请选择已导入的音频素材'));
    try {
      const draft = { sourceInSec: Number($('#bgmSourceIn').value), sourceOutSec: Number($('#bgmSourceOut').value), timelineStartSec: Number($('#bgmTimelineStart').value), loop: false, volume: Number($('#bgmVolume').value), fadeInSec: Number($('#bgmFadeIn').value), fadeOutSec: Number($('#bgmFadeOut').value), originalAudioGain: 1 };
      const validation = await api('/api/prototypes/validateMusicDraft', { method: 'POST', body: JSON.stringify({ input: draft }) });
      if (!validation.result.ok) return report(new Error(validation.result.error.message));
      await bgmPreview.start({ mediaUrl: `/api/projects/${encodeURIComponent(activeProject.projectId)}/assets/${encodeURIComponent(asset.assetId)}/media`, musicDraft: draft, clock: () => previewController.currentTime() });
    } catch (error) { report(error); }
  }

  $('#timelinePlay').addEventListener('click', playTimeline);
  $('#timelinePause').addEventListener('click', () => previewController.pause());
  $('#playheadSeek').addEventListener('input', () => previewController.seek(Number($('#playheadSeek').value)));
  $('#resetPreview').addEventListener('click', () => resetPreview());
  $('#applyPreviewColor').addEventListener('click', applyColorDraft);
  $('#resetPreviewColor').addEventListener('click', () => previewController.setFilter(''));
  $('#startBgm').addEventListener('click', startBgm);
  $('#stopBgm').addEventListener('click', () => bgmPreview.stop());

  return { resetPreview, previewAsset, playTimeline, applyColorDraft, startBgm };
}
