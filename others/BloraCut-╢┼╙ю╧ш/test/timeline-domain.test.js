import test from 'node:test';
import assert from 'node:assert/strict';
import { addRegisteredAsset } from '../src/core/projects/asset-record.js';
import { createProjectRecord } from '../src/core/projects/project-record.js';
import { applyTimelineOperation, isAssetReferenced } from '../src/core/projects/timeline.js';
import { validateTimeline } from '../src/core/projects/timeline-validation.js';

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

test('timeline domain rejects invalid operation values without changing project state', () => {
  const project = createProjectRecord({ projects: [] }, 'Invalid timeline');
  const invalidOperations = [
    Object.assign([], { op: 'track.add', kind: 'video' }),
    { op: 'track.add', kind: 'video-invalid' },
    { op: 'track.add', kind: 'video', name: { toString: 'bad' } },
    { op: 'clip.add', trackId: 'trk_missing', assetId: 'ast_missing', sourceInSec: Number.NaN },
    { op: 'clip.add', trackId: 'trk_missing', assetId: 'ast_missing', timelineStartSec: Number.POSITIVE_INFINITY },
    { op: 'clip.move', clipId: 'clip_missing', timelineStartSec: Number.NaN },
  ];

  for (const operation of invalidOperations) {
    const before = structuredClone(project);
    const result = applyTimelineOperation(project, operation, clone);
    assert.equal(typeof result.error, 'string');
    assert.equal(project.revision, before.revision);
    assert.deepEqual(project.timeline, before.timeline);
    assert.deepEqual(project.history, before.history);
    assert.deepEqual(project.auditLog, before.auditLog);
  }
});

test('large finite timeline times remain valid JSON numbers', () => {
  const value = 1e300;
  assert.equal(JSON.parse(JSON.stringify(value)), value);
  const project = createProjectRecord({ projects: [] }, 'Large timeline time');
  const asset = addRegisteredAsset(project, { kind: 'video', displayName: 'clip.mp4' });
  applyTimelineOperation(project, { op: 'track.add', kind: 'video' }, clone);
  const result = applyTimelineOperation(project, {
    op: 'clip.add', trackId: project.timeline.tracks[0].trackId, assetId: asset.assetId, timelineStartSec: value,
  }, clone);
  assert.equal(result.project.timeline.tracks[0].clips[0].timelineStartSec, value);
});

test('timeline validation rejects overflowing clip extents and malformed playback fields', () => {
  const base = {
    tracks: [{ trackId: 'trk_one', kind: 'video', clips: [{
      clipId: 'clip_one', assetId: 'ast_one', sourceInSec: 0, sourceOutSec: 1,
      timelineStartSec: 0, speed: { rate: 1 }, effects: [],
    }] }],
  };
  const assetsById = new Map([['ast_one', { assetId: 'ast_one', kind: 'video' }]]);
  assert.equal(validateTimeline(base, { assetsById }), true);

  const overflowingExtent = structuredClone(base);
  Object.assign(overflowingExtent.tracks[0].clips[0], { sourceOutSec: 1e308, timelineStartSec: 1e308 });
  assert.equal(validateTimeline(overflowingExtent, { assetsById }), false);

  for (const clipField of [{ speed: { rate: 0 } }, { speed: { rate: Infinity } }, { effects: {} }]) {
    const malformed = structuredClone(base);
    Object.assign(malformed.tracks[0].clips[0], clipField);
    assert.equal(validateTimeline(malformed, { assetsById }), false);
  }
});

test('clip source in-point must precede the known asset duration', () => {
  const project = createProjectRecord({ projects: [] }, 'Source range');
  const asset = addRegisteredAsset(project, { kind: 'video', displayName: 'short.mp4', durationSec: 5 });
  applyTimelineOperation(project, { op: 'track.add', kind: 'video' }, clone);
  const trackId = project.timeline.tracks[0].trackId;
  const before = structuredClone(project);
  assert.equal(applyTimelineOperation(project, { op: 'clip.add', trackId, assetId: asset.assetId, sourceInSec: 5 }, clone).error, 'SOURCE_RANGE_EXCEEDED');
  assert.deepEqual(project, before);
});

test('clip addition and movement reject an overflowing end time before mutation', () => {
  const project = createProjectRecord({ projects: [] }, 'Clip extent');
  const asset = addRegisteredAsset(project, { kind: 'video', displayName: 'clip.mp4' });
  applyTimelineOperation(project, { op: 'track.add', kind: 'video' }, clone);
  const track = project.timeline.tracks[0];
  const addition = { op: 'clip.add', trackId: track.trackId, assetId: asset.assetId, sourceOutSec: 1e308 };

  const beforeAdd = structuredClone(project);
  assert.equal(applyTimelineOperation(project, { ...addition, timelineStartSec: 1e308 }, clone).error, 'INVALID_TIMELINE_POSITION');
  assert.deepEqual(project, beforeAdd);

  applyTimelineOperation(project, addition, clone);
  const beforeMove = structuredClone(project);
  const move = { op: 'clip.move', clipId: track.clips[0].clipId, timelineStartSec: 1e308 };
  assert.equal(applyTimelineOperation(project, move, clone).error, 'INVALID_TIMELINE_POSITION');
  assert.deepEqual(project, beforeMove);
});

test('timeline revision cannot advance beyond the persistable range', () => {
  const project = createProjectRecord({ projects: [] }, 'Revision limit');
  project.revision = Number.MAX_SAFE_INTEGER - 1;
  const before = structuredClone(project);
  assert.deepEqual(applyTimelineOperation(project, { op: 'track.add', kind: 'video' }, clone), { error: 'REVISION_EXHAUSTED' });
  assert.deepEqual(project, before);
});
