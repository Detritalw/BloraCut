import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewController } from '../src/web/preview-controller.js';
import { FakeMedia } from './helpers/fake-media.js';
import { createManualFrames } from './helpers/manual-frames.js';

function project(overrides = {}) {
  return { projectId: 'prj_test', revision: 2, timeline: { tracks: [{ trackId: 'trk_v', kind: 'video', clips: [
    { clipId: 'c1', assetId: 'a1', sourceInSec: 2, sourceOutSec: 4, timelineStartSec: 0, speed: { rate: 1 }, effects: [] },
    { clipId: 'c2', assetId: 'a2', sourceInSec: 1, sourceOutSec: 3, timelineStartSec: 2, speed: { rate: 1 }, effects: [] },
  ] }] }, ...overrides };
}

test('timeline preview maps clips and seek positions while retaining one media element', async () => {
  const video = new FakeMedia(); const frames = createManualFrames(); const times = [];
  const controller = createPreviewController({ video, requestFrame: frames.request, cancelFrame: frames.cancel, now: () => 0, onTime: (time) => times.push(time) });
  const sequence = project();
  const result = await controller.play(sequence);
  assert.equal(result.ok, true);
  assert.equal(video.src, '/api/projects/prj_test/assets/a1/media');
  video.dispatch('loadedmetadata');
  assert.equal(video.currentTime, 2);
  controller.seek(1);
  assert.equal(video.currentTime, 3);
  controller.seek(2);
  assert.equal(video.src, '/api/projects/prj_test/assets/a2/media');
  video.dispatch('loadedmetadata');
  assert.equal(video.currentTime, 1);
  assert.ok(times.length >= 2);
  controller.destroy();
  assert.equal(frames.size(), 0);
  assert.equal(video.src, '');
});

test('preview accepts constant speed and basic color while rejecting gaps, unknown effects and multiple tracks', async () => {
  const video = new FakeMedia(); const controller = createPreviewController({ video, requestFrame: () => 1, cancelFrame: () => {} });
  const sequence = project(); const before = structuredClone(sequence);
  assert.equal(controller.validateSequence(sequence).ok, true);
  const gap = structuredClone(sequence); gap.timeline.tracks[0].clips[1].timelineStartSec = 3;
  assert.match(controller.validateSequence(gap).reason, /间隙或重叠/);
  const effects = structuredClone(sequence); effects.timeline.tracks[0].clips[0].effects = [{ type: 'blur' }];
  assert.match(controller.validateSequence(effects).reason, /基础调色/);
  const color = structuredClone(sequence);
  color.timeline.tracks[0].clips[0].effects = [{ effectId: 'basic-color', type: 'basicColor', params: { brightness: 0.2, contrast: 0, saturation: 0, temperature: 0, sharpen: 0 } }];
  assert.equal(controller.validateSequence(color).ok, true);
  const speed = structuredClone(sequence);
  speed.timeline.tracks[0].clips[0].speed.rate = 2;
  speed.timeline.tracks[0].clips[1].timelineStartSec = 1;
  const speedResult = controller.validateSequence(speed);
  assert.equal(speedResult.ok, true);
  assert.equal(speedResult.durationSec, 3);
  const multi = structuredClone(sequence); multi.timeline.tracks.push({ trackId: 'v2', kind: 'video', clips: [] });
  assert.match(controller.validateSequence(multi).reason, /一个视频轨/);
  await controller.play(sequence);
  assert.deepEqual(sequence, before);
});

test('preview ignores late play completion after stopping the active clip', async () => {
  const video = new FakeMedia();
  const states = [];
  let resolvePlay;
  video.play = () => new Promise((resolve) => { resolvePlay = resolve; });
  const controller = createPreviewController({ video, requestFrame: () => 1, cancelFrame: () => {}, onState: ({ state }) => states.push(state) });
  await controller.play(project());
  const loaded = video.listeners.get('loadedmetadata')[0].fn();
  controller.stop();
  resolvePlay();
  await loaded;
  assert.equal(states.includes('playing'), false);
  assert.equal(controller.isPlaying(), false);
  assert.equal(video.src, '');
});

test('preview ignores late play rejection after switching clips', async () => {
  const video = new FakeMedia();
  const states = [];
  let rejectPlay;
  video.play = () => new Promise((resolve, reject) => { rejectPlay = reject; });
  const controller = createPreviewController({ video, requestFrame: () => 1, cancelFrame: () => {}, onState: ({ state }) => states.push(state) });
  await controller.play(project());
  const loaded = video.listeners.get('loadedmetadata')[0].fn();
  controller.seek(2);
  rejectPlay(new Error('autoplay denied'));
  await loaded;
  assert.equal(states.includes('play-blocked'), false);
  assert.equal(controller.isPlaying(), true);
  assert.equal(video.src, '/api/projects/prj_test/assets/a2/media');
});
