import test from 'node:test';
import assert from 'node:assert/strict';
import { findBgmClip, findBgmTrack, findVideoTrack, readMusicDraft, readOriginalAudio } from '../src/web/timeline/audio-track-editor.js';

function values(overrides = {}) {
  return { assetId: 'ast_music', sourceInSec: '1', sourceOutSec: '9', timelineStartSec: '2', volume: '0.6', fadeInSec: '1', fadeOutSec: '1', loop: false, loopDurationSec: '12', ...overrides };
}

test('music form parser accepts bounded drafts and normalizes numbers', () => {
  const parsed = readMusicDraft(values());
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.draft, { assetId: 'ast_music', sourceInSec: 1, sourceOutSec: 9, timelineStartSec: 2, volume: 0.6, fadeInSec: 1, fadeOutSec: 1, loop: false });
  const looped = readMusicDraft(values({ loop: true, loopDurationSec: '20' }));
  assert.equal(looped.ok, true);
  assert.equal(looped.draft.loopDurationSec, 20);
  assert.equal(readMusicDraft(values({ fadeInSec: '4', fadeOutSec: '4' })).ok, true);
});

test('music form parser rejects invalid gain, fade, range and loop values', () => {
  const cases = [
    { assetId: '' },
    { sourceInSec: '-1' },
    { sourceOutSec: '1' },
    { timelineStartSec: '-1' },
    { volume: '1.1' },
    { fadeInSec: '-1' },
    { fadeInSec: '5', fadeOutSec: '5' },
    { loop: true, loopDurationSec: '0' },
    { loop: true, loopDurationSec: '' },
    { sourceInSec: '' },
  ];
  for (const overrides of cases) assert.equal(readMusicDraft(values(overrides)).ok, false, JSON.stringify(overrides));
});

test('original-audio parser clamps only valid gain and boolean mute', () => {
  assert.deepEqual(readOriginalAudio({ gain: '0.5', muted: true }), { ok: true, gain: 0.5, muted: true });
  assert.deepEqual(readOriginalAudio({ gain: '1', muted: false }), { ok: true, gain: 1, muted: false });
  for (const input of [{ gain: '-0.1' }, { gain: '1.1' }, { gain: '' }, { gain: '0.5', muted: 'yes' }]) {
    assert.equal(readOriginalAudio(input).ok, false);
  }
});

test('BGM track and clip lookup follows the dedicated 配乐 track contract', () => {
  const clip = { clipId: 'clip_music', assetId: 'ast_music', volume: 0.6 };
  const project = { timeline: { tracks: [
    { trackId: 'trk_v', kind: 'video', clips: [] },
    { trackId: 'trk_other', kind: 'audio', name: '音频 2', clips: [] },
    { trackId: 'trk_bgm', kind: 'audio', name: '配乐', clips: [clip] },
  ] } };
  assert.equal(findBgmTrack(project).trackId, 'trk_bgm');
  assert.equal(findBgmClip(project), clip);
  assert.equal(findVideoTrack(project).trackId, 'trk_v');
  assert.equal(findBgmClip({ timeline: { tracks: [] } }), null);
});