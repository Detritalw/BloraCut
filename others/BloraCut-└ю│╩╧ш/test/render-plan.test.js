import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRenderPlan } from '../src/core/renderer/plan.js';

test('render plan builds deterministic inputs and filter graph without executing FFmpeg', () => {
  const project = {
    projectId: 'prj_plan',
    revision: 3,
    assets: [{ assetId: 'asset_one', kind: 'video', storageName: 'ast_one.mp4', durationSec: 4 }],
    timeline: { tracks: [{ trackId: 'track_one', kind: 'video', clips: [{ clipId: 'clip_one', assetId: 'asset_one', sourceInSec: 1, sourceOutSec: 3, timelineStartSec: 0 }] }] },
  };
  const plan = createRenderPlan({ project, trackId: 'track_one', mediaRoot: '/media', outputPath: '/renders/output.mp4' });
  assert.equal(plan.expectedDuration, 2);
  assert.deepEqual(plan.ordered.map((clip) => clip.clipId), ['clip_one']);
  assert.equal(plan.sources[0].asset.assetId, 'asset_one');
  assert.equal(plan.sources[0].file, '/media/ast_one.mp4');
  assert.deepEqual(plan.args.slice(0, 4), ['-hide_banner', '-loglevel', 'error', '-y']);
  assert.ok(plan.args.includes('/media/ast_one.mp4'));
  assert.match(plan.args[plan.args.indexOf('-filter_complex') + 1], /concat=n=1:v=1:a=0\[vout\]/);
  assert.equal(plan.args.at(-1), '/renders/output.mp4');
});

test('render plan rejects invalid or unsupported sequence before process execution', () => {
  assert.throws(() => createRenderPlan({ project: null, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'INVALID_RENDER_INPUT' });
  const project = {
    projectId: 'prj_plan', revision: 1, assets: [{ assetId: 'asset_one', kind: 'video', storageName: 'ast_one.mp4', durationSec: 4 }],
    timeline: { tracks: [{ trackId: 'track_one', kind: 'video', clips: [{ clipId: 'clip_one', assetId: 'asset_one', sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 1 }] }] },
  };
  assert.throws(() => createRenderPlan({ project, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'UNSUPPORTED_SEQUENCE' });
});

test('render plan resolves managed paths from relative roots and rejects missing or escaping assets', () => {
  const project = {
    projectId: 'prj_plan', revision: 1,
    assets: [{ assetId: 'asset_one', kind: 'video', storageName: 'ast_one.mp4', durationSec: 4 }],
    timeline: { tracks: [{ trackId: 'track_one', kind: 'video', clips: [{ clipId: 'clip_one', assetId: 'asset_one', sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0 }] }] },
  };
  const relativePlan = createRenderPlan({ project, trackId: 'track_one', mediaRoot: 'data/media', outputPath: '/out.mp4' });
  assert.ok(path.isAbsolute(relativePlan.args[relativePlan.args.indexOf('-i') + 1]));
  const missingAssetProject = structuredClone(project);
  missingAssetProject.timeline.tracks[0].clips[0].assetId = 'missing';
  assert.throws(() => createRenderPlan({ project: missingAssetProject, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'ASSET_NOT_RENDERABLE' });
  const escapingAssetProject = structuredClone(project);
  escapingAssetProject.assets[0].storageName = '../outside.mp4';
  assert.throws(() => createRenderPlan({ project: escapingAssetProject, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'ASSET_NOT_RENDERABLE' });
});

test('render plan rejects malformed project collections, clips and output paths consistently', () => {
  const valid = {
    revision: 1,
    assets: [{ assetId: 'asset_one', kind: 'video', storageName: 'ast_one.mp4', durationSec: 4 }],
    timeline: { tracks: [{ trackId: 'track_one', kind: 'video', clips: [{ clipId: 'clip_one', assetId: 'asset_one', sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0 }] }] },
  };
  assert.throws(() => createRenderPlan({ project: { ...valid, assets: null }, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'INVALID_RENDER_INPUT' });
  for (const project of [
    { ...valid, timeline: { tracks: null } },
    { ...valid, timeline: { tracks: [{ trackId: 'track_one', kind: 'video', clips: [null] }] } },
  ]) {
    assert.throws(() => createRenderPlan({ project, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'UNSUPPORTED_SEQUENCE' });
  }
  for (const outputPath of ['', '/out.mkv']) {
    assert.throws(() => createRenderPlan({ project: valid, trackId: 'track_one', mediaRoot: '/media', outputPath }), { code: 'INVALID_RENDER_INPUT' });
  }
});

test('render plan rejects ambiguous track IDs and invalid source duration metadata', () => {
  const project = {
    revision: 1,
    assets: [{ assetId: 'asset_one', kind: 'video', storageName: 'ast_one.mp4', durationSec: 4 }],
    timeline: { tracks: [
      { trackId: 'track_one', kind: 'video', clips: [{ clipId: 'clip_one', assetId: 'asset_one', sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0 }] },
      { trackId: 'track_one', kind: 'video', clips: [{ clipId: 'clip_two', assetId: 'asset_one', sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0 }] },
    ] },
  };
  assert.throws(() => createRenderPlan({ project, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'UNSUPPORTED_SEQUENCE' });

  for (const durationSec of [0, -1, Infinity, NaN]) {
    const invalidDuration = structuredClone(project);
    invalidDuration.timeline.tracks = [invalidDuration.timeline.tracks[0]];
    invalidDuration.assets[0].durationSec = durationSec;
    assert.throws(() => createRenderPlan({ project: invalidDuration, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'ASSET_NOT_RENDERABLE' });
  }

  const sourceAtEnd = structuredClone(project);
  sourceAtEnd.timeline.tracks = [sourceAtEnd.timeline.tracks[0]];
  sourceAtEnd.timeline.tracks[0].clips[0].sourceInSec = 4;
  sourceAtEnd.timeline.tracks[0].clips[0].sourceOutSec = 4.5;
  assert.throws(() => createRenderPlan({ project: sourceAtEnd, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'SOURCE_RANGE_EXCEEDED' });
});

test('render plan rejects overflowing clip duration and malformed speed metadata', () => {
  const project = {
    revision: 1,
    assets: [{ assetId: 'asset_one', kind: 'video', storageName: 'ast_one.mp4', durationSec: 1e308 }],
    timeline: { tracks: [{ trackId: 'track_one', kind: 'video', clips: [{
      clipId: 'clip_one', assetId: 'asset_one', sourceInSec: 0, sourceOutSec: 1e308,
      timelineStartSec: 0, speed: { type: 'constant', rate: 0 }, effects: [],
    }] }] },
  };
  assert.throws(() => createRenderPlan({ project, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'UNSUPPORTED_SEQUENCE' });
  project.timeline.tracks[0].clips[0].speed.rate = 1;
  project.timeline.tracks[0].clips[0].timelineStartSec = 1e308;
  assert.throws(() => createRenderPlan({ project, trackId: 'track_one', mediaRoot: '/media', outputPath: '/out.mp4' }), { code: 'UNSUPPORTED_SEQUENCE' });
});
