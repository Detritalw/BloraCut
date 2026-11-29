// Assets & projects panel (module-map: Web features/assets).
// Operates on the single project state through injected callbacks only.
import { $, esc } from '../lib/dom.js';

export function mountAssetsPanel({ api, getProject, setProject, requireProject, report, openProject, loadProjects, previewAsset, resetPreview }) {
  function renderAssets() {
    const activeProject = getProject();
    const assets = activeProject?.assets ?? [];
    $('#assetList').innerHTML = assets.map((a) => `<div class="asset-item"><button type="button" class="asset-open" data-asset-id="${esc(a.assetId)}">${esc(a.displayName)}</button><span><button type="button" data-add-clip="${esc(a.assetId)}">加入</button><button type="button" data-delete-asset="${esc(a.assetId)}" aria-label="删除素材 ${esc(a.displayName)}">删除</button></span></div>`).join('');
    $('#bgmAsset').innerHTML = '<option value="">选择音频素材</option>' + assets.filter((asset) => asset.kind === 'audio' && asset.storageName).map((asset) => `<option value="${esc(asset.assetId)}">${esc(asset.displayName)}</option>`).join('');
    $('#analysisAsset').innerHTML = '<option value="">选择视频素材</option>' + assets.filter((asset) => asset.kind === 'video' && asset.storageName).map((asset) => `<option value="${esc(asset.assetId)}">${esc(asset.displayName)}</option>`).join('');
    document.querySelectorAll('[data-asset-id]').forEach((button) => button.addEventListener('click', () => previewAsset(button.dataset.assetId)));
    $('#assetEmpty').hidden = assets.length > 0;
    document.querySelectorAll('[data-add-clip]').forEach((button) => button.addEventListener('click', () => addClip(button.dataset.addClip)));
    document.querySelectorAll('[data-delete-asset]').forEach((button) => button.addEventListener('click', () => deleteAsset(button.dataset.deleteAsset)));
  }

  async function createProject() {
    const name = window.prompt('项目名称', '新项目');
    if (name === null) return;
    try {
      const { project } = await api('/api/projects', { method: 'POST', body: JSON.stringify({ name }) });
      await loadProjects();
      await openProject(project.projectId);
    } catch (error) { report(error); }
  }

  async function deleteAsset(assetId) {
    const activeProject = getProject();
    if (!activeProject) return;
    const asset = activeProject.assets.find((item) => item.assetId === assetId);
    if (!asset || !window.confirm(`删除素材“${asset.displayName}”？此操作不可撤销。`)) return;
    if ($('#timelineVideo').src.includes(encodeURIComponent(assetId))) resetPreview({ keepPlaceholder: true });
    try {
      await api(`/api/projects/${activeProject.projectId}/assets/${assetId}`, { method: 'DELETE' });
      await openProject(activeProject.projectId);
    } catch (error) { report(error); }
  }

  async function addClip(assetId) {
    const activeProject = getProject();
    if (!activeProject) return;
    const track = activeProject.timeline.tracks.find((item) => item.kind === activeProject.assets.find((asset) => asset.assetId === assetId)?.kind) || activeProject.timeline.tracks[0];
    if (!track) return report(new Error('请先添加视频或音频轨'));
    const asset = activeProject.assets.find((item) => item.assetId === assetId);
    const duration = asset.durationSec ?? 5;
    const timelineStartSec = Math.max(0, ...track.clips.map((clip) => clip.timelineStartSec + (clip.sourceOutSec === null ? 5 : (clip.sourceOutSec - clip.sourceInSec) / (clip.speed?.rate ?? 1))));
    try {
      const { project } = await api(`/api/projects/${activeProject.projectId}/operations`, { method: 'POST', body: JSON.stringify({ baseRevision: activeProject.revision, operation: { op: 'clip.add', trackId: track.trackId, assetId, sourceInSec: 0, sourceOutSec: duration, timelineStartSec } }) });
      setProject(project);
    } catch (error) { report(error); }
  }

  async function uploadFile(file) {
    const activeProject = getProject();
    if (!activeProject || !file) return;
    try {
      if (file.size > 100 * 1024 * 1024) throw new Error('单个文件不能超过 100 MiB。');
      $('#saveStatus').textContent = '正在上传并探测…';
      const response = await fetch(`/api/projects/${encodeURIComponent(activeProject.projectId)}/assets/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name) }, body: file });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message ?? '上传失败');
      await openProject(activeProject.projectId);
      previewAsset(body.asset.assetId);
    } catch (error) { report(error); }
  }

  $('#newProject').addEventListener('click', createProject);
  $('#projectPicker').addEventListener('click', () => $('#projectList').scrollIntoView({ block: 'nearest' }));
  $('#fileInput').addEventListener('change', (event) => { const file = event.target.files?.[0]; event.target.value = ''; uploadFile(file); });

  return { renderAssets, createProject, addClip, deleteAsset, uploadFile };
}
