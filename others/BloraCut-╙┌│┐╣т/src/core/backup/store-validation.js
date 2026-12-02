import { BackupError } from './errors.js';
import { isManagedMediaStorageName } from '../media/types.js';
import { migrateProjectStore } from '../projects/persistence.js';

export function validateStore(document) {
  let state;
  try {
    state = migrateProjectStore(document).state;
  } catch (error) {
    throw new BackupError('INVALID_STORE', '项目 store 结构或 schemaVersion 无效。', { cause: error.message });
  }
  const seenAssets = new Set();
  const assets = [];
  for (const project of state.projects) {
    if (!project || typeof project.projectId !== 'string' || !Array.isArray(project.assets)) throw new BackupError('INVALID_STORE', '项目或素材列表结构无效。');
    for (const asset of project.assets) {
      if (!asset || typeof asset.assetId !== 'string') throw new BackupError('INVALID_STORE', 'Asset ID 无效。');
      if (seenAssets.has(asset.assetId)) throw new BackupError('DUPLICATE_ASSET_ID', '项目数据包含重复 assetId。', { assetId: asset.assetId });
      seenAssets.add(asset.assetId);
      if (!asset.storageName) { assets.push({ projectId: project.projectId, assetId: asset.assetId, status: 'unresolved-metadata-only' }); continue; }
      if (!isManagedMediaStorageName(asset.storageName)) throw new BackupError('INVALID_STORAGE_REFERENCE', '项目包含不安全的媒体存储引用。', { projectId: project.projectId, assetId: asset.assetId });
      assets.push({ projectId: project.projectId, assetId: asset.assetId, storageName: asset.storageName, status: 'referenced' });
    }
  }
  return assets;
}
