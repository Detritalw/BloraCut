// Assets & projects panel (module-map: Web features/assets).
// Operates on the single project state through injected callbacks only.
import { $ } from '../lib/query.js';
import { esc } from '../lib/html.js';
import { createAssetUploadController } from '../assets/upload-controller.js';

export function mountAssetsPanel({ api, getProject, requireProject, report, openProject, previewAsset, resetPreview, addAssetToTimeline }) {
  function renderAssets() {
    const activeProject = getProject();
    const assets = activeProject?.assets ?? [];
    $('#assetList').innerHTML = assets.map((a) => `<div class="asset-item"><button type="button" class="asset-open" data-asset-id="${esc(a.assetId)}">${esc(a.displayName)}</button><span><button type="button" data-add-clip="${esc(a.assetId)}" aria-label="将 ${esc(a.displayName)} 加入时间线">加入</button><button type="button" data-delete-asset="${esc(a.assetId)}" aria-label="删除素材 ${esc(a.displayName)}">删除</button></span></div>`).join('');
    $('#bgmAsset').innerHTML = '<option value="">选择音频素材</option>' + assets.filter((asset) => asset.kind === 'audio' && asset.storageName).map((asset) => `<option value="${esc(asset.assetId)}">${esc(asset.displayName)}</option>`).join('');
    $('#analysisAsset').innerHTML = '<option value="">选择视频素材</option>' + assets.filter((asset) => asset.kind === 'video' && asset.storageName).map((asset) => `<option value="${esc(asset.assetId)}">${esc(asset.displayName)}</option>`).join('');
    document.querySelectorAll('[data-asset-id]').forEach((button) => button.addEventListener('click', () => previewAsset(button.dataset.assetId)));
    $('#assetEmpty').hidden = assets.length > 0;
    document.querySelectorAll('[data-add-clip]').forEach((button) => button.addEventListener('click', () => addAssetToTimeline(button.dataset.addClip).catch(report)));
    document.querySelectorAll('[data-delete-asset]').forEach((button) => button.addEventListener('click', () => deleteAsset(button.dataset.deleteAsset)));
  }

  async function deleteAsset(assetId) {
    const activeProject = requireProject();
    if (!activeProject) return;
    const asset = activeProject.assets.find((item) => item.assetId === assetId);
    if (!asset || !window.confirm(`删除素材“${asset.displayName}”？此操作不可撤销。`)) return;
    if ($('#timelineVideo').src.includes(encodeURIComponent(assetId))) resetPreview({ keepPlaceholder: true });
    try {
      await api(`/api/projects/${activeProject.projectId}/assets/${encodeURIComponent(assetId)}`, { method: 'DELETE' });
      await openProject(activeProject.projectId);
    } catch (error) { report(error); }
  }

  const upload = createAssetUploadController({ getProject, openProject, previewAsset, report, onState: (state) => {
    if (state === 'uploading') $('#saveStatus').textContent = '正在上传并探测…';
  } });

  $('#fileInput').addEventListener('change', (event) => { const file = event.target.files?.[0]; event.target.value = ''; upload.uploadFile(file); });

  return { renderAssets, deleteAsset, uploadFile: upload.uploadFile };
}
