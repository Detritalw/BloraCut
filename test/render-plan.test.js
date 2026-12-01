import test from 'node:test';
import assert from 'node:assert/strict';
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
