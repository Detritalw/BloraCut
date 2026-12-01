import path from 'node:path';
import { BackupError } from './errors.js';

const STORAGE_NAME = /^ast_[a-f0-9-]+\.(mp4|mov|webm|mkv|mp3|wav|m4a|ogg)$/;

export function validateStore(document) {
  if (!document || ![0, 1].includes(document.schemaVersion) || !Array.isArray(document.projects) || (document.schemaVersion === 1 && !Array.isArray(document.jobs))) throw new BackupError('INVALID_STORE', '项目 store 结构或 schemaVersion 无效。');
  const seenAssets = new Set();
  const assets = [];
  for (const project of document.projects) {
    if (!project || typeof project.projectId !== 'string' || !Array.isArray(project.assets)) throw new BackupError('INVALID_STORE', '项目或素材列表结构无效。');
    for (const asset of project.assets) {
      if (!asset || typeof asset.assetId !== 'string') throw new BackupError('INVALID_STORE', 'Asset ID 无效。');
      if (seenAssets.has(asset.assetId)) throw new BackupError('DUPLICATE_ASSET_ID', '项目数据包含重复 assetId。', { assetId: asset.assetId });
      seenAssets.add(asset.assetId);
      if (!asset.storageName) { assets.push({ projectId: project.projectId, assetId: asset.assetId, status: 'unresolved-metadata-only' }); continue; }
      if (typeof asset.storageName !== 'string' || !STORAGE_NAME.test(asset.storageName) || path.basename(asset.storageName) !== asset.storageName) throw new BackupError('INVALID_STORAGE_REFERENCE', '项目包含不安全的媒体存储引用。', { projectId: project.projectId, assetId: asset.assetId });
      assets.push({ projectId: project.projectId, assetId: asset.assetId, storageName: asset.storageName, status: 'referenced' });
    }
  }
  return assets;
}
