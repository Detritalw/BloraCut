import test from 'node:test';
import assert from 'node:assert/strict';
import { addRegisteredAsset } from '../src/core/projects/asset-record.js';
import { createProjectRecord } from '../src/core/projects/project-record.js';
import { applyTimelineOperation, isAssetReferenced } from '../src/core/projects/timeline.js';

const clone = structuredClone;

test('timeline operation validates references and records one revision and audit entry', () => {
  const project = createProjectRecord({ projects: [] }, 'Timeline');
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
  assert.equal(isAssetReferenced(project, asset.assetId), true);
  const clipId = project.timeline.tracks[0].clips[0].clipId;
  applyTimelineOperation(project, { op: 'clip.remove', clipId }, clone);
  assert.equal(isAssetReferenced(project, asset.assetId), false);
});
