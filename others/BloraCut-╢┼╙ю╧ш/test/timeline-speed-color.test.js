import test from 'node:test';
import assert from 'node:assert/strict';
import { addRegisteredAsset } from '../src/core/projects/asset-record.js';
import { createProjectRecord } from '../src/core/projects/project-record.js';
import { applyTimelineOperation } from '../src/core/projects/timeline.js';
import { validateTimeline } from '../src/core/projects/timeline-validation.js';

const clone = structuredClone;

function projectWithClip() {
  const project = createProjectRecord({ projects: [] }, 'Speed color');
  const asset = addRegisteredAsset(project, { kind: 'video', displayName: 'clip.mp4', durationSec: 10 });
  applyTimelineOperation(project, { op: 'track.add', kind: 'video' }, clone);
  const trackId = project.timeline.tracks[0].trackId;
  applyTimelineOperation(project, { op: 'clip.add', trackId, assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 8, timelineStartSec: 0 }, clone);
  return { project, clipId: project.timeline.tracks[0].clips[0].clipId };
}

const effect = {
  effectId: 'basic-color', type: 'basicColor',
  params: { brightness: 0.2, contrast: 0, saturation: 0.1, temperature: 0, sharpen: 0 },
};

test('clip.speed.set changes only speed, records revision/audit and is undoable', () => {
  const { project, clipId } = projectWithClip();
  const start = project.revision;
  const result = applyTimelineOperation(project, { op: 'clip.speed.set', clipId, speed: { type: 'constant', rate: 2 } }, clone);
  assert.equal(result.error, undefined);
  assert.equal(project.timeline.tracks[0].clips[0].speed.rate, 2);
  assert.equal(project.revision, start + 1);
  assert.equal(project.auditLog.at(-1).operation.op, 'clip.speed.set');
  assert.equal(project.history.length, start + 1);
  const undo = applyTimelineOperation(project, { op: 'clip.speed.set', clipId, speed: { type: 'constant', rate: 1 } }, clone);
  assert.equal(undo.error, undefined);
  assert.equal(project.timeline.tracks[0].clips[0].speed.rate, 1);
});

test('effect.set upserts one basicColor effect and effect.remove is idempotent', () => {
  const { project, clipId } = projectWithClip();
  assert.equal(applyTimelineOperation(project, { op: 'effect.set', clipId, effect }, clone).error, undefined);
  assert.equal(project.timeline.tracks[0].clips[0].effects.length, 1);
  assert.deepEqual(project.timeline.tracks[0].clips[0].effects[0], effect);
  const updated = { ...effect, params: { ...effect.params, saturation: 0.4 } };
  assert.equal(applyTimelineOperation(project, { op: 'effect.set', clipId, effect: updated }, clone).error, undefined);
  assert.equal(project.timeline.tracks[0].clips[0].effects.length, 1);
  assert.deepEqual(project.timeline.tracks[0].clips[0].effects[0], updated);
  assert.equal(applyTimelineOperation(project, { op: 'effect.remove', clipId, effectId: 'basic-color' }, clone).error, undefined);
  assert.deepEqual(project.timeline.tracks[0].clips[0].effects, []);
  assert.equal(applyTimelineOperation(project, { op: 'effect.remove', clipId, effectId: 'basic-color' }, clone).error, undefined);
  const neutral = { effectId: 'basic-color', type: 'basicColor', params: { brightness: 0, contrast: 0, saturation: 0, temperature: 0, sharpen: 0 } };
  assert.equal(applyTimelineOperation(project, { op: 'effect.set', clipId, effect: neutral }, clone).error, undefined);
  assert.deepEqual(project.timeline.tracks[0].clips[0].effects, []);
});

test('invalid speed/effect operations fail atomically before revision or audit changes', () => {
  const { project, clipId } = projectWithClip();
  const before = structuredClone(project);
  const invalid = [
    { op: 'clip.speed.set', clipId, speed: { type: 'constant', rate: 8 } },
    { op: 'clip.speed.set', clipId, speed: { type: 'curve', rate: 1 } },
    { op: 'effect.set', clipId, effect: { ...effect, type: 'blur' } },
    { op: 'effect.set', clipId, effect: { ...effect, params: { ...effect.params, command: 'ffmpeg' } } },
    { op: 'effect.remove', clipId: '', effectId: 'basic-color' },
    { op: 'clip.speed.set', clipId: 'missing', speed: { type: 'constant', rate: 2 } },
  ];
  for (const operation of invalid) {
    const result = applyTimelineOperation(project, operation, clone);
    assert.equal(typeof result.error, 'string');
    assert.deepEqual(project.timeline, before.timeline);
    assert.equal(project.revision, before.revision);
    assert.deepEqual(project.auditLog, before.auditLog);
  }
});

test('timeline persistence accepts saved speed/basicColor and rejects unsafe effects', () => {
  const { project, clipId } = projectWithClip();
  applyTimelineOperation(project, { op: 'clip.speed.set', clipId, speed: { type: 'constant', rate: 1.5 } }, clone);
  applyTimelineOperation(project, { op: 'effect.set', clipId, effect }, clone);
  const assetsById = new Map(project.assets.map((asset) => [asset.assetId, asset]));
  assert.equal(validateTimeline(project.timeline, { assetsById }), true);
  const unsafe = structuredClone(project.timeline);
  unsafe.tracks[0].clips[0].effects[0].params.command = 'rm -rf /';
  assert.equal(validateTimeline(unsafe, { assetsById }), false);
  const outOfRange = structuredClone(project.timeline);
  outOfRange.tracks[0].clips[0].speed.rate = 0.1;
  assert.equal(validateTimeline(outOfRange, { assetsById }), false);
});