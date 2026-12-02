import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewClipPlayer } from '../src/web/preview/clip-player.js';
import { FakeMedia } from './helpers/fake-media.js';

function setup(overrides = {}) {
  const video = new FakeMedia();
  let time = 0;
  let playing = true;
  const states = [];
  const player = createPreviewClipPlayer({
    video,
    getProject: () => ({ projectId: 'prj_test' }),
    getTimelineTime: () => time,
    isPlaying: () => playing,
    stopClock: () => { playing = false; },
    onDecodeError: () => { playing = false; },
    emit: (state, details) => states.push({ state, ...details }),
    mediaUrl: (projectId, assetId) => `/media/${projectId}/${assetId}`,
    ...overrides,
  });
  return { player, video, states, setTime: (value) => { time = value; }, isPlaying: () => playing };
}

const clip = { clipId: 'clip1', assetId: 'asset1', sourceInSec: 2, sourceOutSec: 6, timelineStartSec: 1, speed: { rate: 2 } };

test('clip player maps timeline time to source time and ignores stale media events', async () => {
  const { player, video, states, setTime } = setup();
  player.setClip(clip, true);
  const staleLoaded = video.listeners.get('loadedmetadata')[0];
  setTime(1);
  player.setClip({ ...clip, clipId: 'clip2', assetId: 'asset2' }, false);
  staleLoaded.fn();
  assert.equal(video.currentTime, 0);
  video.dispatch('loadedmetadata');
  assert.equal(video.src, '/media/prj_test/asset2');
  assert.equal(video.currentTime, 2);
  setTime(2);
  player.sync();
  assert.equal(video.currentTime, 4);
  assert.deepEqual(states.map(({ state }) => state), ['loading', 'loading', 'ready']);
  player.detach();
  assert.equal(video.src, '');
});

test('clip player stops the playback clock on decode or autoplay failure', async () => {
  const decode = setup();
  decode.player.setClip(clip, false);
  decode.video.dispatch('error');
  assert.equal(decode.isPlaying(), false);
  assert.equal(decode.states.at(-1).state, 'decode-error');

  const blocked = setup();
  blocked.video.play = async () => { throw new Error('blocked'); };
  blocked.player.setClip(clip, true);
  blocked.video.dispatch('loadedmetadata');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(blocked.isPlaying(), false);
  assert.equal(blocked.states.at(-1).state, 'play-blocked');
});
