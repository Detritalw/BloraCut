import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewController, createBgmPreview } from '../src/web/preview-controller.js';

class FakeMedia {
  constructor() { this.currentTime = 0; this.duration = 20; this.readyState = 1; this.playbackRate = 1; this.volume = 1; this.loop = false; this.style = {}; this.listeners = new Map(); this.paused = true; this.src = ''; }
  addEventListener(type, fn, options = {}) { const list = this.listeners.get(type) ?? []; list.push({ fn, once: options.once }); this.listeners.set(type, list); }
  removeEventListener(type, fn) { this.listeners.set(type, (this.listeners.get(type) ?? []).filter((item) => item.fn !== fn)); }
  removeAttribute(name) { if (name === 'src') this.src = ''; }
  load() { this.currentTime = Math.min(this.currentTime, this.duration); }
  pause() { this.paused = true; }
  async play() { this.paused = false; return Promise.resolve(); }
  dispatch(type) { const handlers = [...(this.listeners.get(type) ?? [])]; for (const item of handlers) { item.fn(); if (item.once) this.removeEventListener(type, item.fn); } }
}

function manualFrames() {
  let next = 0; const callbacks = new Map();
  return { request(fn) { const id = ++next; callbacks.set(id, fn); return id; }, cancel(id) { callbacks.delete(id); }, tick(timestamp = 16) { const current = [...callbacks.values()]; callbacks.clear(); for (const cb of current) cb(timestamp); }, size() { return callbacks.size; } };
}

function project(overrides = {}) {
  return { projectId: 'prj_test', revision: 2, timeline: { tracks: [{ trackId: 'trk_v', kind: 'video', clips: [
    { clipId: 'c1', assetId: 'a1', sourceInSec: 2, sourceOutSec: 4, timelineStartSec: 0, speed: { rate: 1 }, effects: [] },
    { clipId: 'c2', assetId: 'a2', sourceInSec: 1, sourceOutSec: 3, timelineStartSec: 2, speed: { rate: 1 }, effects: [] },
  ] }] }, ...overrides };
}

test('timeline preview maps clips and seek positions while retaining one media element', async () => {
  const video = new FakeMedia(); const frames = manualFrames(); const times = [];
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

test('preview rejects multiple tracks, gaps, effects, non-1x and preserves project snapshot', async () => {
  const video = new FakeMedia(); const controller = createPreviewController({ video, requestFrame: () => 1, cancelFrame: () => {} });
  const sequence = project(); const before = structuredClone(sequence);
  assert.equal(controller.validateSequence(sequence).ok, true);
  const gap = structuredClone(sequence); gap.timeline.tracks[0].clips[1].timelineStartSec = 3;
  assert.match(controller.validateSequence(gap).reason, /间隙或重叠/);
  const effects = structuredClone(sequence); effects.timeline.tracks[0].clips[0].effects = [{ type: 'blur' }];
  assert.match(controller.validateSequence(effects).reason, /1×/);
  const speed = structuredClone(sequence); speed.timeline.tracks[0].clips[0].speed.rate = 2;
  assert.match(controller.validateSequence(speed).reason, /1×/);
  const multi = structuredClone(sequence); multi.timeline.tracks.push({ trackId: 'v2', kind: 'video', clips: [] });
  assert.match(controller.validateSequence(multi).reason, /一个视频轨/);
  await controller.play(sequence);
  assert.deepEqual(sequence, before);
});

test('BGM audition maps source trim, fades and cleans up on stop', async () => {
  const audio = new FakeMedia(); let clockTime = 4; const frames = manualFrames();
  const bgm = createBgmPreview({ audio, requestFrame: frames.request, cancelFrame: frames.cancel });
  const draft = { sourceInSec: 2, sourceOutSec: 8, timelineStartSec: 3, loop: false, volume: 0.8, fadeInSec: 2, fadeOutSec: 2, originalAudioGain: 0.5 };
  const started = await bgm.start({ mediaUrl: '/asset/audio', musicDraft: draft, clock: () => clockTime });
  assert.equal(started.ok, true);
  frames.tick();
  assert.equal(audio.currentTime, 3);
  assert.equal(audio.volume, 0.4);
  bgm.pause();
  assert.equal(audio.paused, true);
  await bgm.resume();
  bgm.stop();
  assert.equal(frames.size(), 0);
  assert.equal(audio.paused, true);
  assert.equal(audio.src, '');
  assert.equal(audio.volume, 1);
});
