// Timeline panel (module-map: Web features/timeline).
// Pure rendering + operation dispatch through the single project state.
import { $ } from '../lib/query.js';
import { renderTimeline as renderTimelineMarkup } from '../timeline/presenter.js';
import { createAudioTrackEditor } from '../timeline/audio-track-editor.js';

export function mountTimelinePanel({ api, getProject, setProject, mutateProject, report, openProject, previewController, bgmPreview }) {
  const audioTrackEditor = createAudioTrackEditor({ api, getProject, setProject, mutateProject, report, openProject, previewController, bgmPreview });
  function renderTimeline() {
    const activeProject = getProject();
    if (!activeProject) return;
    // Clips are absolutely positioned at their true timeline offset (12px/s,
    // same scale as the ruler and playhead) so gaps/overlaps render honestly.
    $('#tracks').innerHTML = renderTimelineMarkup(activeProject);
    document.querySelectorAll('[data-preview-clip]').forEach((element) => {
      element.tabIndex = 0;
      element.setAttribute('role', 'button');
      const seekToClip = () => { const clip = getProject()?.timeline.tracks.flatMap((track) => track.clips).find((item) => item.clipId === element.dataset.previewClip); if (clip) previewController.seek(clip.timelineStartSec); };
      element.addEventListener('click', (event) => { if (event.target.closest('button')) return; seekToClip(); });
      element.addEventListener('keydown', (event) => { if ((event.key === 'Enter' || event.key === ' ') && event.target === element) { event.preventDefault(); seekToClip(); } });
    });
    document.querySelectorAll('[data-move-clip]').forEach((button) => button.addEventListener('click', () => moveClip(button.dataset.moveClip)));
    document.querySelectorAll('[data-remove-clip]').forEach((button) => button.addEventListener('click', () => removeClip(button.dataset.removeClip)));
    $('#revision').textContent = `Revision ${activeProject.revision}`;
    $('#undo').disabled = !activeProject.history.length;
    $('#redo').disabled = !activeProject.redoStack.length;
    audioTrackEditor.render();
  }

  // All revision-bearing writes go through the serialized mutation queue and
  // read the freshest snapshot at execution time; a REVISION_CONFLICT (e.g. an
  // edit from another tab) triggers one reload instead of a dead-end error.
  async function submitOperation(buildBody) {
    return mutateProject(async (activeProject) => {
      try {
        const { project } = await api(`/api/projects/${activeProject.projectId}/operations`, { method: 'POST', body: JSON.stringify(buildBody(activeProject)) });
        setProject(project);
        return project;
      } catch (error) {
        if (error.code === 'REVISION_CONFLICT') { await openProject(activeProject.projectId); report(new Error('项目版本已变化，已为你刷新到最新版本；请重试刚才的操作。')); return null; }
        throw error;
      }
    });
  }

  async function addTrack(kind) {
    return submitOperation((project) => ({ baseRevision: project.revision, operation: { op: 'track.add', kind } }));
  }

  async function moveClip(clipId) {
    return submitOperation((project) => {
      const clip = project.timeline.tracks.flatMap((track) => track.clips).find((item) => item.clipId === clipId);
      if (!clip) throw new Error('片段已不存在，请刷新后重试。');
      return { baseRevision: project.revision, operation: { op: 'clip.move', clipId, timelineStartSec: clip.timelineStartSec + 1 } };
    });
  }

  async function removeClip(clipId) {
    if (!window.confirm('从时间线移除此片段？')) return null;
    return submitOperation((project) => ({ baseRevision: project.revision, operation: { op: 'clip.remove', clipId } }));
  }

  async function changeTimeline(action) {
    return mutateProject(async (activeProject) => {
      try {
        const { project } = await api(`/api/projects/${activeProject.projectId}/${action}`, { method: 'POST', body: JSON.stringify({ baseRevision: activeProject.revision }) });
        setProject(project);
        return project;
      } catch (error) {
        if (error.code === 'REVISION_CONFLICT') { await openProject(activeProject.projectId); report(new Error('项目版本已变化，已为你刷新到最新版本；请重试刚才的操作。')); return null; }
        throw error;
      }
    });
  }

  $('#addVideoTrack').addEventListener('click', () => addTrack('video'));
  $('#addAudioTrack').addEventListener('click', () => addTrack('audio'));
  $('#undo').addEventListener('click', () => changeTimeline('undo'));
  $('#redo').addEventListener('click', () => changeTimeline('redo'));

  return { renderTimeline, addTrack, moveClip, removeClip, changeTimeline, audioTrackEditor };
}
