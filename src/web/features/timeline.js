// Timeline panel (module-map: Web features/timeline).
// Pure rendering + operation dispatch through the single project state.
import { $, esc } from '../lib/dom.js';

export function mountTimelinePanel({ api, getProject, setProject, report, previewController }) {
  function renderTimeline() {
    const activeProject = getProject();
    if (!activeProject) return;
    const tracks = activeProject.timeline.tracks ?? [];
    $('#tracks').innerHTML = '<div id="timelinePlayhead" class="timeline-playhead"></div>' + (tracks.length ? tracks.map((track) => `<div class="track"><span class="track-label">${esc(track.name)}</span>${track.clips.length ? track.clips.map((clip) => { const asset = activeProject.assets.find((item) => item.assetId === clip.assetId); const duration = clip.sourceOutSec === null ? 5 : Math.max(.25, (clip.sourceOutSec - clip.sourceInSec) / (clip.speed?.rate ?? 1)); return `<div class="clip" data-preview-clip="${esc(clip.clipId)}" title="${esc(asset?.displayName ?? clip.assetId)}" style="margin-left:${Math.min(clip.timelineStartSec * 12, 240)}px;width:${Math.max(48, Math.min(600, duration * 12))}px"><span>${esc(asset?.displayName ?? '素材')}</span><button type="button" data-move-clip="${esc(clip.clipId)}" aria-label="向后移动片段">→</button><button type="button" data-remove-clip="${esc(clip.clipId)}" aria-label="删除片段">×</button></div>` }).join('') : '<div class="track-empty">从左侧素材库登记后添加片段</div>'}</div>`).join('') : '<div class="empty">添加视频或音频轨道开始编辑</div>');
    document.querySelectorAll('[data-preview-clip]').forEach((button) => button.addEventListener('click', () => { const clip = activeProject.timeline.tracks.flatMap((track) => track.clips).find((item) => item.clipId === button.dataset.previewClip); if (clip) previewController.seek(clip.timelineStartSec); }));
    document.querySelectorAll('[data-move-clip]').forEach((button) => button.addEventListener('click', () => moveClip(button.dataset.moveClip)));
    document.querySelectorAll('[data-remove-clip]').forEach((button) => button.addEventListener('click', () => removeClip(button.dataset.removeClip)));
    $('#revision').textContent = `Revision ${activeProject.revision}`;
    $('#undo').disabled = !activeProject.history.length;
    $('#redo').disabled = !activeProject.redoStack.length;
  }

  async function addTrack(kind) {
    const activeProject = getProject();
    if (!activeProject) return report(new Error('请先创建或选择项目'));
    try {
      const { project } = await api(`/api/projects/${activeProject.projectId}/operations`, { method: 'POST', body: JSON.stringify({ baseRevision: activeProject.revision, operation: { op: 'track.add', kind } }) });
      setProject(project);
    } catch (error) { report(error); }
  }

  async function moveClip(clipId) {
    const activeProject = getProject();
    const clip = activeProject.timeline.tracks.flatMap((track) => track.clips).find((item) => item.clipId === clipId);
    if (!clip) return;
    try {
      const { project } = await api(`/api/projects/${activeProject.projectId}/operations`, { method: 'POST', body: JSON.stringify({ baseRevision: activeProject.revision, operation: { op: 'clip.move', clipId, timelineStartSec: clip.timelineStartSec + 1 } }) });
      setProject(project);
    } catch (error) { report(error); }
  }

  async function removeClip(clipId) {
    const activeProject = getProject();
    if (!window.confirm('从时间线移除此片段？')) return;
    try {
      const { project } = await api(`/api/projects/${activeProject.projectId}/operations`, { method: 'POST', body: JSON.stringify({ baseRevision: activeProject.revision, operation: { op: 'clip.remove', clipId } }) });
      setProject(project);
    } catch (error) { report(error); }
  }

  async function changeTimeline(action) {
    const activeProject = getProject();
    if (!activeProject) return;
    try {
      const { project } = await api(`/api/projects/${activeProject.projectId}/${action}`, { method: 'POST', body: JSON.stringify({ baseRevision: activeProject.revision }) });
      setProject(project);
    } catch (error) { report(error); }
  }

  $('#addVideoTrack').addEventListener('click', () => addTrack('video'));
  $('#addAudioTrack').addEventListener('click', () => addTrack('audio'));
  $('#undo').addEventListener('click', () => changeTimeline('undo'));
  $('#redo').addEventListener('click', () => changeTimeline('redo'));

  return { renderTimeline, addTrack, moveClip, removeClip, changeTimeline };
}
