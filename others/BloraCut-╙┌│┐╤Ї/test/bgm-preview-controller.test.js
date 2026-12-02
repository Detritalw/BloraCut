import test from 'node:test';
import assert from 'node:assert/strict';
import { bgmGainAtElapsed, bgmSourceTimeAt, createBgmPreview, musicClipDuration } from '../src/web/bgm-preview-controller.js';
import { FakeMedia } from './helpers/fake-media.js';
import { createManualFrames } from './helpers/manual-frames.js';

function musicClip(overrides = {}) {
  return { sourceInSec: 2, sourceOutSec: 8, timelineStartSec: 3, loop: false, volume: 0.8, fadeInSec: 2, fadeOutSec: 2, ...overrides };
}

test('BGM audition maps source trim, fades and cleans up on stop', async () => {
  const audio = new FakeMedia();
  const frames = createManualFrames();
  const bgm = createBgmPreview({ audio, requestFrame: frames.request, cancelFrame: frames.cancel });
  const started = await bgm.start({ mediaUrl: '/asset/audio', musicClip: musicClip(), clock: () => 4 });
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

test('BGM gain and source mapping cover fades, loop wrap and clip bounds', () => {
  const clip = musicClip({ volume: 0.5, fadeInSec: 1, fadeOutSec: 1 });
  assert.equal(musicClipDuration(clip), 6);
  assert.equal(bgmGainAtElapsed(clip, 0), 0);
  assert.equal(bgmGainAtElapsed(clip, 0.5), 0.25);
  assert.equal(bgmGainAtElapsed(clip, 3), 0.5);
  assert.equal(bgmGainAtElapsed(clip, 5.5), 0.25);
  assert.equal(bgmGainAtElapsed(clip, 6), 0);
  assert.equal(bgmSourceTimeAt(clip, 0), 2);
  assert.equal(bgmSourceTimeAt(clip, 3), 5);
  assert.equal(bgmSourceTimeAt(clip, 7), 9);
  const looped = musicClip({ loop: true, loopDurationSec: 10 });
  assert.equal(musicClipDuration(looped), 10);
  assert.equal(bgmSourceTimeAt(looped, 8), 4);
  assert.equal(bgmSourceTimeAt(looped, 0), 2);
});

test('BGM pauses outside the clip and resumes after seeking back into range', async () => {
  const audio = new FakeMedia();
  const frames = createManualFrames();
  const states = [];
  let timelineTime = 4;
  const bgm = createBgmPreview({ audio, requestFrame: frames.request, cancelFrame: frames.cancel, onState: ({ state }) => states.push(state) });
  await bgm.start({ mediaUrl: '/asset/audio', musicClip: musicClip(), clock: () => timelineTime });
  timelineTime = 20;
  frames.tick();
  assert.equal(audio.paused, true);
  assert.equal(audio.volume, 0);
  assert.equal(states.includes('outside-track'), true);
  timelineTime = 5;
  frames.tick();
  assert.equal(audio.paused, false);
  assert.equal(audio.currentTime, 4);
  bgm.stop();
});

test('BGM seeks and drift-corrects while paused for scrubbing', async () => {
  const audio = new FakeMedia();
  const frames = createManualFrames();
  let timelineTime = 4;
  const bgm = createBgmPreview({ audio, requestFrame: frames.request, cancelFrame: frames.cancel });
  await bgm.start({ mediaUrl: '/asset/audio', musicClip: musicClip(), clock: () => timelineTime });
  bgm.pause();
  timelineTime = 6;
  bgm.seek();
  assert.equal(audio.paused, true);
  assert.equal(audio.currentTime, 5);
  await bgm.resume();
  assert.equal(audio.paused, false);
  bgm.stop();
});

test('BGM reports decode failures without crashing and destroys listeners', async () => {
  const audio = new FakeMedia();
  const frames = createManualFrames();
  const states = [];
  const bgm = createBgmPreview({ audio, requestFrame: frames.request, cancelFrame: frames.cancel, onState: ({ state, message }) => states.push([state, message]) });
  assert.equal((await bgm.start({ mediaUrl: '/asset/audio', musicClip: musicClip(), clock: () => 4 })).ok, true);
  audio.dispatch('error');
  assert.equal(states.at(-1)[0], 'decode-error');
  assert.match(states.at(-1)[1], /无法解码/);
  assert.equal(frames.size(), 0);
  assert.equal(audio.src, '');
  bgm.destroy();
  audio.dispatch('error');
  assert.equal(states.filter(([state]) => state === 'decode-error').length, 1);
});

test('BGM rejects invalid clips and surfaces autoplay rejection', async () => {
  const audio = new FakeMedia();
  const frames = createManualFrames();
  const bgm = createBgmPreview({ audio, requestFrame: frames.request, cancelFrame: frames.cancel });
  assert.deepEqual(await bgm.start({ mediaUrl: '/asset/audio', musicClip: { sourceInSec: 3, sourceOutSec: 2 }, clock: () => 0 }), { ok: false, error: 'INVALID_CLIP' });
  audio.play = async () => { throw new Error('autoplay denied'); };
  const states = [];
  const rejected = createBgmPreview({ audio, requestFrame: frames.request, cancelFrame: frames.cancel, onState: ({ state }) => states.push(state) });
  const result = await rejected.start({ mediaUrl: '/asset/audio', musicClip: musicClip(), clock: () => 4 });
  assert.equal(result.error, 'PLAY_BLOCKED');
  assert.deepEqual(states, ['play-blocked']);
});