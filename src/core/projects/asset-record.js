import { randomUUID } from 'node:crypto';

export function addRegisteredAsset(project, input) {
  const asset = { assetId: `ast_${randomUUID()}`, kind: input.kind, displayName: input.displayName.trim(), status: 'registered', createdAt: new Date().toISOString(), ...(input.durationSec === undefined ? {} : { durationSec: input.durationSec }) };
  project.assets.push(asset); project.updatedAt = asset.createdAt;
  return asset;
}

export function addImportedAssetRecord(project, media) {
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
