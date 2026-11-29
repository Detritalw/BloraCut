// Browser composition root (module-map: Web composition/state).
// Owns the single current-project state and wires feature panels through
// injected callbacks. Feature panels never import each other.
import { createPreviewController, createBgmPreview } from '/preview-controller.js';
import { $, esc } from './lib/dom.js';
import { createApi } from './lib/api.js';
import { createProjectState, createPreferences } from './lib/project-state.js';
import { mountAssetsPanel } from './features/assets.js';
import { mountTimelinePanel } from './features/timeline.js';
import { mountPreviewPanel } from './features/preview.js';
import { mountAnalysisReviewPanel } from './features/analysis-review.js';
import { mountExportPanel } from './features/export.js';
import { mountLayout } from './features/layout.js';

const api = createApi();
const { setPreference, getPreference, resetPreferences } = createPreferences();
const timelineVideo = $('#timelineVideo');
const bgmAudio = $('#bgmAudio');

function report(error) { $('#errorMessage').textContent = error.message; $('#saveStatus').textContent = '操作失败'; }

const previewController = createPreviewController({ video: timelineVideo, onTime: (time) => { const displayed = $('#playhead'); if (displayed) { const minutes = Math.floor(time / 60); const seconds = time - minutes * 60; displayed.textContent = `${String(minutes).padStart(2, '0')}:${seconds.toFixed(1).padStart(4, '0')}`; } const seek = $('#playheadSeek'); if (seek && document.activeElement !== seek) seek.value = String(time); const marker = $('#timelinePlayhead'); if (marker) marker.style.left = `${87 + time * 12}px`; }, onState: (state) => { const labels = { loading: '正在加载片段…', ready: '片段已就绪', playing: '试听播放中（临时预览）', paused: '已暂停', ended: '时间线播放完成', gap: '播放头位于空隙', unsupported: '该时间线超出试听子集', 'decode-error': '浏览器无法解码此格式', 'play-blocked': '请点击播放以授权浏览器播放' }; $('#previewState').textContent = labels[state.state] ?? state.message ?? state.state; $('#timelinePlay').disabled = state.state === 'unsupported' || state.state === 'empty'; $('#timelinePause').disabled = state.state === 'paused' || state.state === 'stopped'; if (state.state === 'unsupported') $('#previewPlaceholder').textContent = state.message; } });
const bgmPreview = createBgmPreview({ audio: bgmAudio, onState: (state) => { if (state.state === 'play-blocked') report(new Error(state.message)); } });
timelineVideo.addEventListener('pause', () => bgmPreview.pause());
timelineVideo.addEventListener('play', () => bgmPreview.resume());
timelineVideo.addEventListener('seeked', () => bgmPreview.seek());

let assetsPanel; let timelinePanel; let previewPanel; let reviewPanel; let exportPanel;

const projectState = createProjectState({
  onError: report,
  onLoaded: () => { assetsPanel?.renderAssets(); timelinePanel?.renderTimeline(); exportPanel?.renderTracks(); },
});
const { getProject, setProject, requireProject, mutateProject } = projectState;

async function loadProjects() {
  const { projects } = await api('/api/projects');
  $('#projectList').innerHTML = projects.length ? projects.map((p) => `<button class="project-item" data-project="${esc(p.projectId)}">${esc(p.name)}<span>r${p.revision}</span></button>`).join('') : '<div class="empty">尚无项目</div>';
  document.querySelectorAll('[data-project]').forEach((button) => button.addEventListener('click', () => openProject(button.dataset.project)));
}

let openingProject = null;

async function openProject(id) {
  // Serialize project switches: a slow load must not overwrite a newer choice.
  const run = (openingProject ?? Promise.resolve()).then(() => loadProject(id));
  openingProject = run.catch(() => {});
  return run;
}

async function loadProject(id) {
  try {
    previewPanel.resetPreview();
    $('#playheadSeek').disabled = true;
    $('#playheadSeek').value = '0';
    $('#previewPlaceholder').innerHTML = '<strong>预览画布</strong>选择时间线视频片段后可播放。';
    const { project } = await api(`/api/projects/${encodeURIComponent(id)}`);
    reviewPanel.resetAnalysisUi();
    setProject(project);
    setPreference('bloracut-last-project', JSON.stringify(id));
    $('#projectName').textContent = project.name;
    $('#revision').textContent = `Revision ${project.revision}`;
    $('#saveStatus').textContent = '已加载';
    $('#fileInput').disabled = false;
    $('#undo').disabled = !project.history.length;
    $('#redo').disabled = !project.redoStack.length;
    assetsPanel.renderAssets();
    timelinePanel.renderTimeline();
    exportPanel.renderTracks();
    $('#errorMessage').textContent = '';
  } catch (error) { report(error); }
}

const shared = { api, getProject, setProject, requireProject, mutateProject, report, openProject, loadProjects, previewController, bgmPreview, timelineVideo };
previewPanel = mountPreviewPanel(shared);
assetsPanel = mountAssetsPanel({ ...shared, previewAsset: previewPanel.previewAsset, resetPreview: previewPanel.resetPreview });
timelinePanel = mountTimelinePanel(shared);
reviewPanel = mountAnalysisReviewPanel(shared);
exportPanel = mountExportPanel(shared);
mountLayout({ setPreference, getPreference, resetPreferences });

try {
  await loadProjects();
  const recent = JSON.parse(getPreference('bloracut-last-project', 'null'));
  if (recent) await openProject(recent);
} catch (error) { report(error); }
