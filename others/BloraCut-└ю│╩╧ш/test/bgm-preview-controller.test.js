import test from 'node:test';
import assert from 'node:assert/strict';
import { createBgmPreview } from '../src/web/bgm-preview-controller.js';
import { FakeMedia } from './helpers/fake-media.js';
import { createManualFrames } from './helpers/manual-frames.js';

test('BGM audition maps source trim, fades and cleans up on stop', async () => {
  const audio = new FakeMedia();
  const frames = createManualFrames();
  const bgm = createBgmPreview({ audio, requestFrame: frames.request, cancelFrame: frames.cancel });
  const draft = { sourceInSec: 2, sourceOutSec: 8, timelineStartSec: 3, loop: false, volume: 0.8, fadeInSec: 2, fadeOutSec: 2, originalAudioGain: 0.5 };
  const started = await bgm.start({ mediaUrl: '/asset/audio', musicDraft: draft, clock: () => 4 });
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
