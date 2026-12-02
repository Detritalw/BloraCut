import test from 'node:test';
import assert from 'node:assert/strict';
import { mountPrototypeDemos } from '../src/web/analysis/prototype-demos.js';

test('prototype demo controls call the matching API with current project clip inputs', async () => {
  const elements = new Map();
  const requests = [];
  const clicks = new Map();
  const values = { '#speedTarget': '4', '#colorBrightness': '0.8', '#musicVolume': '0.5', '#keyframeTime': '1', '#effectType': 'vignette', '#effectAmount': '0.4', '#effectTime': '2' };
  for (const selector of ['#prototypeResult', '#runSpeed', '#runLook', '#runMusic', '#runKeyframe', '#runEffect', '#speedTarget', '#colorBrightness', '#musicVolume', '#keyframeTime', '#effectType', '#effectAmount', '#effectTime']) {
    elements.set(selector, { value: values[selector], addEventListener: (event, handler) => clicks.set(selector, handler) });
  }
  const project = { timeline: { tracks: [{ clips: [{ sourceInSec: 1, sourceOutSec: 5 }] }] } };
  mountPrototypeDemos({
    api: async (url, options) => { requests.push({ url, body: JSON.parse(options.body) }); return { result: { ok: true } }; },
    getProject: () => project,
    report: (error) => { throw error; },
    select: (selector) => elements.get(selector),
  });
  await clicks.get('#runSpeed')();
  assert.deepEqual(requests[0], { url: '/api/prototypes/suggestConstantSpeed', body: { input: { sourceDurationSec: 4, targetDurationSec: 4, minRate: 0.25, maxRate: 4 } } });
  assert.equal(elements.get('#prototypeResult').textContent, '{\n  "ok": true\n}');
  await clicks.get('#runKeyframe')();
  assert.deepEqual(requests[1], { url: '/api/prototypes/evaluateLinearKeyframes', body: { args: [[{ time: 0, value: 0 }, { time: 2, value: 1 }], 1] } });
  await clicks.get('#runEffect')();
  assert.deepEqual(requests[2], { url: '/api/prototypes/evaluateEffectStack', body: { args: [[{ effectId: 'demo', type: 'vignette', params: { amount: 0.4 } }], 2, { target: 'export' }] } });
});
