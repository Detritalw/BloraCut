import { randomUUID } from 'node:crypto';

export function createProjectRecord(state, name, now = new Date().toISOString()) {
  const project = { schemaVersion: 1, projectId: `prj_${randomUUID()}`, name: name.trim(), revision: 0, createdAt: now, updatedAt: now, assets: [], timeline: { tracks: [] }, history: [], redoStack: [], proposals: [], advisories: [], auditLog: [] };
  state.projects.push(project);
  return project;
}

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
  if (project.timeline.tracks.some((track) => track.clips.some((clip) => clip.assetId === assetId))) return { error: 'ASSET_IN_USE' };
  const [asset] = project.assets.splice(index, 1); project.updatedAt = new Date().toISOString();
  project.auditLog ??= [];
  project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'asset.deleted', assetId, at: project.updatedAt });
  return { asset };
}

export function applyTimelineOperation(project, operation, clone, now = new Date().toISOString()) {
  const before = clone(project.timeline);
  let operationError = null;
  if (operation.op === 'track.add') {
    project.timeline.tracks.push({ trackId: `trk_${randomUUID()}`, kind: operation.kind, name: operation.name?.trim() || `${operation.kind} ${project.timeline.tracks.length + 1}`, clips: [] });
  } else if (operation.op === 'clip.add') {
    const track = project.timeline.tracks.find((item) => item.trackId === operation.trackId);
    const asset = project.assets.find((item) => item.assetId === operation.assetId);
    if (!track) operationError = 'TRACK_NOT_FOUND';
    else if (!asset) operationError = 'ASSET_NOT_FOUND';
    else if (track.kind !== asset.kind && !(track.kind === 'video' && asset.kind === 'image')) operationError = 'ASSET_TRACK_KIND_MISMATCH';
    else if (operation.timelineStartSec != null && (!Number.isFinite(operation.timelineStartSec) || operation.timelineStartSec < 0)) operationError = 'INVALID_TIMELINE_POSITION';
    else if ((operation.sourceInSec ?? 0) < 0 || (operation.sourceOutSec != null && operation.sourceOutSec <= (operation.sourceInSec ?? 0))) operationError = 'INVALID_SOURCE_RANGE';
    else if (asset.durationSec !== undefined && (operation.sourceOutSec ?? asset.durationSec) > asset.durationSec) operationError = 'SOURCE_RANGE_EXCEEDED';
    else track.clips.push({ clipId: `clip_${randomUUID()}`, assetId: operation.assetId, sourceInSec: operation.sourceInSec ?? 0, sourceOutSec: operation.sourceOutSec ?? asset.durationSec ?? null, timelineStartSec: operation.timelineStartSec ?? 0, speed: { type: 'constant', rate: 1 }, effects: [] });
  } else if (operation.op === 'clip.remove') {
    const track = project.timeline.tracks.find((item) => item.clips.some((clip) => clip.clipId === operation.clipId));
    if (!track) operationError = 'CLIP_NOT_FOUND';
    else track.clips = track.clips.filter((clip) => clip.clipId !== operation.clipId);
  } else if (operation.op === 'clip.move') {
    const clip = project.timeline.tracks.flatMap((track) => track.clips).find((item) => item.clipId === operation.clipId);
    if (!clip) operationError = 'CLIP_NOT_FOUND';
    else if (!Number.isFinite(operation.timelineStartSec) || operation.timelineStartSec < 0) operationError = 'INVALID_TIMELINE_POSITION';
    else clip.timelineStartSec = operation.timelineStartSec;
  } else operationError = 'UNSUPPORTED_OPERATION';
  if (operationError) return { error: operationError };
  project.history.push(before); project.redoStack = []; project.revision += 1; project.updatedAt = now;
  project.auditLog ??= [];
  project.auditLog.push({ sequence: project.auditLog.length + 1, type: 'timeline.operation', operation: clone(operation), revision: project.revision, at: project.updatedAt });
  return { project };
}
