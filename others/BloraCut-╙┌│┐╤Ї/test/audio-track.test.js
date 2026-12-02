import test from 'node:test';
import assert from 'node:assert/strict';
import { addRegisteredAsset } from '../src/core/projects/asset-record.js';
import { createProjectRecord } from '../src/core/projects/project-record.js';
import { applyTimelineOperation } from '../src/core/projects/timeline.js';
import { validateTimeline } from '../src/core/projects/timeline-validation.js';
import { migrateProjectStore } from '../src/core/projects/persistence.js';
import { exceedsAssetDuration, validateTimelineOperation } from '../src/api/contracts/timeline-validation.js';

const clone = structuredClone;

function musicOperation(overrides = {}) {
  return { op: 'audio.music.set', assetId: 'ast_music', sourceInSec: 1, sourceOutSec: 5, timelineStartSec: 2, volume: 0.6, fadeInSec: 1, fadeOutSec: 1, loop: false, ...overrides };
}

function projectWithMusic() {
  const project = createProjectRecord({ projects: [] }, 'BGM');
  const music = addRegisteredAsset(project, { kind: 'audio', displayName: 'music.wav', durationSec: 30 });
  return { project, music };
}

test('audio.music.set owns one dedicated BGM track and validates source range', () => {
  const { project, music } = projectWithMusic();
  const result = applyTimelineOperation(project, musicOperation({ assetId: music.assetId }), clone);
  assert.equal(result.error, undefined);
  assert.equal(project.revision, 1);
  const track = project.timeline.tracks.find((item) => item.name === '配乐');
  assert.equal(track.kind, 'audio');
  assert.equal(track.clips.length, 1);
  assert.equal(track.clips[0].volume, 0.6);
  assert.equal(track.clips[0].fadeInSec, 1);
  assert.equal(validateTimeline(project.timeline, { assetsById: new Map([[music.assetId, music]]) }), true);

  const replaced = applyTimelineOperation(project, musicOperation({ assetId: music.assetId, volume: 0.2, timelineStartSec: 4 }), clone);
  assert.equal(replaced.error, undefined);
  assert.equal(project.timeline.tracks.filter((item) => item.name === '配乐').length, 1);
  assert.equal(project.timeline.tracks.find((item) => item.name === '配乐').clips.length, 1);
  assert.equal(project.timeline.tracks.find((item) => item.name === '配乐').clips[0].volume, 0.2);
  assert.equal(project.auditLog.length, 2);

  const before = structuredClone(project);
  assert.equal(applyTimelineOperation(project, musicOperation({ assetId: music.assetId, sourceId: '', sourceOutSec: 31 }), clone).error, 'SOURCE_RANGE_EXCEEDED');
  assert.deepEqual(project, before);
});

test('audio music values enforce gain, fade and loop boundaries before mutation', () => {
  const { project, music } = projectWithMusic();
  const valid = musicOperation({ assetId: music.assetId, sourceInSec: 0, sourceOutSec: 2, fadeInSec: 1, fadeOutSec: 1 });
  assert.equal(applyTimelineOperation(project, valid, clone).error, undefined);
  const before = structuredClone(project);
  for (const overrides of [
    { volume: -0.1 }, { volume: 1.1 }, { volume: Infinity },
    { fadeInSec: -1 }, { fadeOutSec: -1 }, { fadeInSec: 1.1, fadeOutSec: 1 },
    { loop: true }, { loop: true, loopDurationSec: 4, fadeInSec: 2, fadeOutSec: 3 },
    { loop: false, loopDurationSec: 4 }, { loop: 'yes' },
  ]) {
    assert.equal(applyTimelineOperation(project, { ...valid, ...overrides }, clone).error, 'INVALID_AUDIO_SETTINGS', JSON.stringify(overrides));
    assert.deepEqual(project, before);
  }
  const looped = applyTimelineOperation(project, { ...valid, loop: true, loopDurationSec: 8, fadeInSec: 1, fadeOutSec: 1 }, clone);
  assert.equal(looped.error, undefined);
  const clip = project.timeline.tracks.find((item) => item.name === '配乐').clips[0];
  assert.equal(clip.loop, true);
  assert.equal(clip.loopDurationSec, 8);
});

test('audio.original.set only updates an existing video track with valid gain and mute', () => {
  const { project, music } = projectWithMusic();
  applyTimelineOperation(project, { op: 'track.add', kind: 'video' }, clone);
  const videoTrack = project.timeline.tracks.find((item) => item.kind === 'video');
  const audioTrack = project.timeline.tracks.find((item) => item.kind === 'audio') ?? { trackId: 'trk_audio_missing', kind: 'audio' };
  const applied = applyTimelineOperation(project, { op: 'audio.original.set', trackId: videoTrack.trackId, gain: 0.35, muted: true }, clone);
  assert.equal(applied.error, undefined);
  assert.equal(videoTrack.originalAudioGain, 0.35);
  assert.equal(videoTrack.originalAudioMuted, true);
  const before = structuredClone(project);
  for (const operation of [
    { op: 'audio.original.set', trackId: 'trk_missing', gain: 1, muted: false },
    { op: 'audio.original.set', trackId: videoTrack.trackId, gain: 2, muted: false },
    { op: 'audio.original.set', trackId: videoTrack.trackId, gain: 1, muted: 'no' },
    { op: 'audio.original.set', trackId: audioTrack.trackId, gain: 1, muted: false },
  ]) {
    assert.equal(typeof applyTimelineOperation(project, operation, clone).error, 'string');
    assert.deepEqual(project, before);
  }
  assert.equal(validateTimeline(project.timeline, { assetsById: new Map([[music.assetId, music]]) }), true);
});

test('timeline validation and persistence reject malformed audio fields', () => {
  const project = createProjectRecord({ projects: [] }, 'Persist BGM');
  const music = addRegisteredAsset(project, { kind: 'audio', displayName: 'music.wav', durationSec: 30 });
  applyTimelineOperation(project, musicOperation({ assetId: music.assetId }), clone);
  const assets = project.assets;
  const persisted = { schemaVersion: 1, projects: [{ ...project, assets, timeline: structuredClone(project.timeline) }], jobs: [] };
  assert.equal(migrateProjectStore(persisted).migrated, false);

  for (const mutate of [
    (clip) => { clip.volume = 1.5; },
    (clip) => { clip.fadeInSec = -1; },
    (clip) => { clip.loop = true; },
    (clip) => { clip.loop = false; clip.loopDurationSec = 4; },
  ]) {
    const timeline = structuredClone(project.timeline);
    mutate(timeline.tracks.find((track) => track.kind === 'audio').clips[0]);
    assert.equal(validateTimeline(timeline, { assetsById: new Map([[music.assetId, music]]) }), false);
    assert.throws(() => migrateProjectStore({ schemaVersion: 1, projects: [{ ...project, assets, timeline }], jobs: [] }), /schema 无效/);
  }

  const badVideo = structuredClone(project.timeline);
  badVideo.tracks.push({ trackId: 'trk_v', kind: 'video', clips: [], originalAudioGain: 2 });
  assert.equal(validateTimeline(badVideo, { assetsById: new Map([[music.assetId, music]]) }), false);
});

test('audio operation contract accepts legal shapes and reports asset duration overflow', () => {
  assert.equal(validateTimelineOperation(musicOperation()), null);
  assert.equal(validateTimelineOperation(musicOperation({ volume: 2 })), '操作不在允许范围内或参数无效。');
  assert.equal(validateTimelineOperation(musicOperation({ fadeInSec: -1 })), '操作不在允许范围内或参数无效。');
  assert.equal(validateTimelineOperation(musicOperation({ loop: true })), '操作不在允许范围内或参数无效。');
  assert.equal(validateTimelineOperation(musicOperation({ loop: true, loopDurationSec: 5 })), null);
  assert.equal(validateTimelineOperation({ op: 'audio.original.set', trackId: 'trk_v', gain: 1, muted: false }), null);
  assert.equal(validateTimelineOperation({ op: 'audio.original.set', trackId: 'trk_v', gain: 1, muted: 'false' }), '操作不在允许范围内或参数无效。');
  const project = { assets: [{ assetId: 'ast_music', durationSec: 10 }] };
  assert.equal(exceedsAssetDuration({ op: 'audio.music.set', assetId: 'ast_music', sourceOutSec: 11 }, project), true);
  assert.equal(exceedsAssetDuration({ op: 'audio.music.set', assetId: 'ast_music', sourceOutSec: 10 }, project), false);
});