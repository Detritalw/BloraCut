import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMusicDraft, musicGainAtTime } from '../src/core/group-prototypes/music.js';

test('music draft validates trims, fades, loop and gains and computes a fade envelope', () => {
  const draft = { sourceInSec: 1, sourceOutSec: 11, timelineStartSec: 2, loop: false, volume: 0.8, fadeInSec: 2, fadeOutSec: 4, originalAudioGain: 0.5 };
  const before = structuredClone(draft);
  assert.equal(validateMusicDraft(draft).sourceDurationSec, 10);
  assert.equal(musicGainAtTime(draft, 0).gain, 0);
  assert.equal(musicGainAtTime(draft, 1).gain, 0.4);
  assert.equal(musicGainAtTime(draft, 8).gain, 0.4);
  assert.equal(musicGainAtTime(draft, 10).gain, 0);
  assert.equal(validateMusicDraft({ ...draft, fadeInSec: 6, fadeOutSec: 5 }).ok, false);
  assert.equal(validateMusicDraft({ ...draft, volume: 1.1 }).ok, false);
  assert.deepEqual(draft, before);
});
