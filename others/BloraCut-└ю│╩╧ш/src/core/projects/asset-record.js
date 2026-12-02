import { randomUUID } from 'node:crypto';
import { isStorageNameForAsset } from '../media/types.js';

export function addRegisteredAsset(project, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || !['video', 'audio', 'image', 'other'].includes(input.kind)
    || typeof input.displayName !== 'string' || !input.displayName.trim() || input.displayName.length > 200
    || (input.durationSec !== undefined && (!Number.isFinite(input.durationSec) || input.durationSec <= 0))) return { error: 'INVALID_ASSET' };
  const asset = { assetId: `ast_${randomUUID()}`, kind: input.kind, displayName: input.displayName.trim(), status: 'registered', createdAt: new Date().toISOString(), ...(input.durationSec === undefined ? {} : { durationSec: input.durationSec }) };
  project.assets.push(asset); project.updatedAt = asset.createdAt;
  return asset;
}

export function addImportedAssetRecord(project, media) {
  if (!media || typeof media !== 'object' || Array.isArray(media)
    || typeof media.assetId !== 'string' || !/^ast_[a-f0-9-]+$/.test(media.assetId)
    || !['video', 'audio'].includes(media.kind)
    || project.assets.some((asset) => asset.assetId === media.assetId)
    || typeof media.displayName !== 'string' || !media.displayName.trim() || media.displayName.length > 200
    || media.status !== 'ready' || !Number.isFinite(media.durationSec) || media.durationSec <= 0
    || !Number.isSafeInteger(media.byteSize) || media.byteSize <= 0
    || typeof media.mimeType !== 'string' || !media.mimeType
    || !isStorageNameForAsset(media.storageName, media.assetId)
    || project.assets.some((asset) => asset.storageName === media.storageName)
    || !Array.isArray(media.streams)) return { error: 'INVALID_ASSET' };
  const asset = { assetId: media.assetId, kind: media.kind, displayName: media.displayName, status: media.status, createdAt: new Date().toISOString(), durationSec: media.durationSec, mimeType: media.mimeType, byteSize: media.byteSize, format: media.format, streams: media.streams, storageName: media.storageName };
  project.assets.push(asset); project.updatedAt = asset.createdAt;
  return asset;
}

export function removeAssetRecord(project, assetId) {
  const index = project.assets.findIndex((asset) => asset.assetId === assetId);
  if (index < 0) return null;
  const [asset] = project.assets.splice(index, 1); project.updatedAt = new Date().toISOString();
  project.auditLog ??= [];
  project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'asset.deleted', assetId, at: project.updatedAt });
  return { asset };
}
