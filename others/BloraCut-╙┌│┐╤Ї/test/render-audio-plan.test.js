import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRenderPlan } from '../src/core/renderer/plan.js';

const mediaRoot = path.resolve('media-test');
const outputPath = path.join(path.resolve('render-test'), 'out.mp4');

function musicClip(overrides = {}) {
  return {
    clipId: 'clip_music', assetId: 'ast_music', sourceInSec: 1, sourceOutSec: 5, timelineStartSec: 2,
    speed: { type: 'constant', rate: 1 }, effects: [], volume: 0.4, fadeInSec: 1, fadeOutSec: 1, loop: false,
    ...overrides,
  };
}

function planProject({ videoExtra = {}, music = musicClip(), audioTrack = true } = {}) {
  const tracks = [{
    trackId: 'trk_video', kind: 'video', clips: [{
      clipId: 'clip_video', assetId: 'ast_video', sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0,
      speed: { type: 'constant', rate: 1 }, effects: [],
    }], ...videoExtra,
  }];
  if (audioTrack) tracks.push({ trackId: 'trk_bgm', kind: 'audio', name: '配乐', clips: music ? [music] : [] });
  return {
    projectId: 'prj_audio_plan', revision: 2,
    assets: [
      { assetId: 'ast_video', kind: 'video', storageName: 'ast_video.mp4', durationSec: 10 },
      { assetId: 'ast_music', kind: 'audio', storageName: 'ast_music.wav', durationSec: 8, streams: [{ kind: 'audio', sampleRate: 48_000 }] },
    ],
    timeline: { tracks },
  };
}

function graphOf(plan) {
  return plan.args[plan.args.indexOf('-filter_complex') + 1];
}

test('render plan mixes BGM with original audio and maps the mixed output', () => {
  const plan = createRenderPlan({ project: planProject(), trackId: 'trk_video', mediaRoot, outputPath });
  assert.equal(plan.expectedDuration, 2);
  assert.equal(plan.musicSources.length, 1);
  assert.equal(plan.musicSources[0].file, path.join(mediaRoot, 'ast_music.wav'));
  assert.equal(plan.args.filter((arg) => arg === '-i').length, 2);
  const graph = graphOf(plan);
  assert.match(graph, /\[1:a:0\]atrim=start=1:end=5,asetpts=PTS-STARTPTS/);
  assert.match(graph, /,volume=0\.4/);
  assert.match(graph, /afade=t=in:st=0:d=1/);
  assert.match(graph, /afade=t=out:st=3:d=1/);
  assert.match(graph, /adelay=2000:all=1\[bgm0\]/);
  assert.match(graph, /\[aout\]volume=1\[original\]/);
  assert.match(graph, /\[original\]\[bgm0\]amix=inputs=2:duration=first:dropout_transition=0:normalize=0\[amix\]/);
  assert.equal(plan.args[plan.args.indexOf('-map', plan.args.indexOf('-map') + 1) + 1], '[amix]');
});

test('render plan loops the trimmed BGM unit and applies muted original audio', () => {
  const project = planProject({
    videoExtra: { originalAudioGain: 0.25, originalAudioMuted: true },
    music: musicClip({ sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0, loop: true, loopDurationSec: 5, volume: 0.5, fadeInSec: 0, fadeOutSec: 0.5 }),
  });
  const graph = graphOf(createRenderPlan({ project, trackId: 'trk_video', mediaRoot, outputPath }));
  assert.match(graph, /aloop=loop=-1:size=96000,atrim=duration=5,asetpts=PTS-STARTPTS/);
  assert.match(graph, /afade=t=out:st=4\.5:d=0\.5/);
  assert.match(graph, /\[aout\]volume=0\[original\]/);
});

test('render plan applies original-audio gain without BGM and preserves the old map', () => {
  const project = planProject({ audioTrack: false, videoExtra: { originalAudioGain: 0.25 } });
  const plan = createRenderPlan({ project, trackId: 'trk_video', mediaRoot, outputPath });
  assert.equal(plan.musicSources.length, 0);
  assert.doesNotMatch(graphOf(plan), /amix|bgm/);
  assert.match(graphOf(plan), /\[aout\]volume=0\.25\[original\]/);
  assert.equal(plan.args[plan.args.indexOf('-map', plan.args.indexOf('-map') + 1) + 1], '[original]');
});

test('render plan rejects malformed or unsupported BGM clips', () => {
  const cases = [
    { music: musicClip({ assetId: 'ast_missing' }), code: 'ASSET_NOT_RENDERABLE' },
    { music: musicClip({ sourceOutSec: 9 }), code: 'SOURCE_RANGE_EXCEEDED' },
    { music: musicClip({ effects: [{ type: 'fade' }] }), code: 'UNSUPPORTED_SEQUENCE' },
    { music: musicClip({ speed: { type: 'constant', rate: 2 } }), code: 'UNSUPPORTED_SEQUENCE' },
    { music: musicClip({ loop: true }), code: 'UNSUPPORTED_SEQUENCE' },
    { music: musicClip({ assetId: 'ast_video' }), code: 'ASSET_NOT_RENDERABLE' },
    { music: musicClip({ volume: 2 }), code: 'UNSUPPORTED_SEQUENCE' },
  ];
  for (const { music, code } of cases) {
    assert.throws(() => createRenderPlan({ project: planProject({ music }), trackId: 'trk_video', mediaRoot, outputPath }), { code }, JSON.stringify(music));
  }
});