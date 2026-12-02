import test from 'node:test';
import assert from 'node:assert/strict';
import { mountPrototypeDemos } from '../src/web/analysis/prototype-demos.js';

test('prototype demo controls call the matching API with current project clip inputs', async () => {
  const elements = new Map();
  const calls = [];
  const clicks = new Map();
  const values = { '#speedTarget': '4', '#colorBrightness': '0.8', '#musicVolume': '0.5', '#keyframeTime': '1', '#effectType': 'gaussianBlur', '#effectTime': '0.5' };
  for (const selector of ['#prototypeResult', '#effectPrototypeResult', '#runSpeed', '#runLook', '#runMusic', '#runKeyframe', '#runEffectPanel', '#runEffectEvaluation', '#migrateEffect', '#speedTarget', '#colorBrightness', '#musicVolume', '#keyframeTime', '#effectType', '#effectTime']) {
    elements.set(selector, { value: values[selector], textContent: '', addEventListener: (event, handler) => clicks.set(selector, handler) });
  }
  const project = { timeline: { tracks: [{ clips: [{ sourceInSec: 1, sourceOutSec: 5 }] }] } };
  mountPrototypeDemos({
    api: async (url, options) => { calls.push({ url, body: JSON.parse(options.body) }); return { result: { ok: true } }; },
    getProject: () => project,
    report: (error) => { throw error; },
    select: (selector) => elements.get(selector),
  });
  await clicks.get('#runSpeed')();
  assert.deepEqual(calls[0], { url: '/api/prototypes/suggestConstantSpeed', body: { input: { sourceDurationSec: 4, targetDurationSec: 4, minRate: 0.25, maxRate: 4 } } });
  assert.equal(elements.get('#prototypeResult').textContent, '{\n  "ok": true\n}');
  await clicks.get('#runKeyframe')();
  assert.deepEqual(calls[1], { url: '/api/prototypes/evaluateLinearKeyframes', body: { args: [[{ time: 0, value: 0 }, { time: 2, value: 1 }], 1] } });
  await clicks.get('#runEffectPanel')();
  assert.deepEqual(calls[2].body.args[0], 'gaussianBlur');
  assert.deepEqual(calls[2].body.args[1], { instance: { effectId: 'fx_blur', type: 'gaussianBlur', params: { radius: 12, quality: 'high' } }, time: 0.5 });
  assert.equal(elements.get('#effectPrototypeResult').textContent, '{\n  "ok": true\n}');
  await clicks.get('#runEffectEvaluation')();
  assert.equal(calls[3].url, '/api/prototypes/evaluateEffectParams');
  assert.deepEqual(calls[3].body.args, [{ effectId: 'fx_blur', type: 'gaussianBlur', params: { radius: 12, quality: 'high' } }, 0.5]);
  await clicks.get('#migrateEffect')();
  assert.deepEqual(calls[4], { url: '/api/prototypes/migrateEffectInstance', body: { input: { id: 'fx_legacy', type: 'opacity', params: { opacity: 0.4 } } } });
});