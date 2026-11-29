import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectRecord, addRegisteredAsset, addImportedAssetRecord, removeAssetRecord, applyTimelineOperation } from '../src/core/projects/domain.js';

const clone = structuredClone;

test('project and asset domain helpers create prototype records without persistence coupling', () => {
  const state = { projects: [] };
  const project = createProjectRecord(state, '  Demo  ', '2026-01-01T00:00:00.000Z');
  assert.equal(project.name, 'Demo');
  assert.equal(project.revision, 0);
  assert.equal(state.projects[0].projectId, project.projectId);
  const registered = addRegisteredAsset(project, { kind: 'video', displayName: ' clip.mp4 ', durationSec: 4 });
  assert.equal(registered.displayName, 'clip.mp4');
  const imported = addImportedAssetRecord(project, { assetId: 'ast_import', kind: 'audio', displayName: 'music.wav', status: 'ready', durationSec: 3, mimeType: 'audio/wav', byteSize: 5, format: 'wav', streams: [], storageName: 'ast_import.wav' });
  assert.equal(imported.storageName, 'ast_import.wav');
  assert.equal(project.assets.length, 2);
});

test('timeline domain helper enforces operation boundaries and records audit/revision once', () => {
  const state = { projects: [] };
  const project = createProjectRecord(state, 'Timeline');
  const asset = addRegisteredAsset(project, { kind: 'video', displayName: 'clip.mp4', durationSec: 5 });
  const trackResult = applyTimelineOperation(project, { op: 'track.add', kind: 'video' }, clone);
  assert.equal(trackResult.project.revision, 1);
  const trackId = project.timeline.tracks[0].trackId;
  const failed = applyTimelineOperation(project, { op: 'clip.add', trackId: 'missing', assetId: asset.assetId }, clone);
  assert.equal(failed.error, 'TRACK_NOT_FOUND');
  assert.equal(project.revision, 1);
  const added = applyTimelineOperation(project, { op: 'clip.add', trackId, assetId: asset.assetId, sourceInSec: 1, sourceOutSec: 4, timelineStartSec: 0 }, clone);
  assert.equal(added.project.revision, 2);
  assert.equal(project.auditLog.length, 2);
  const inUse = removeAssetRecord(project, asset.assetId);
  assert.equal(inUse.error, 'ASSET_IN_USE');
  const clipId = project.timeline.tracks[0].clips[0].clipId;
  applyTimelineOperation(project, { op: 'clip.remove', clipId }, clone);
  assert.ok(removeAssetRecord(project, asset.assetId).asset);
});
