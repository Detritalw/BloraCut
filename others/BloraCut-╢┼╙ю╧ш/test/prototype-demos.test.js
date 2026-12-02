import test from 'node:test';
import assert from 'node:assert/strict';
import { mountPrototypeDemos } from '../src/web/analysis/prototype-demos.js';

test('prototype demo controls call the matching API with current project clip inputs', async () => {
  const elements = new Map();
  const requests = [];
  const clicks = new Map();
  for (const selector of ['#prototypeResult', '#runSpeed', '#runLook', '#runMusic', '#runKeyframe', '#speedTarget', '#colorBrightness', '#musicVolume', '#keyframeTime']) {
    elements.set(selector, { value: ({ '#speedTarget': '4', '#colorBrightness': '0.8', '#musicVolume': '0.5', '#keyframeTime': '1' })[selector], addEventListener: (event, handler) => clicks.set(selector, handler) });
  }
  const project = { timeline: { tracks: [{ clips: [{ sourceInSec: 1, sourceOutSec: 5 }] }] } };
  mountPrototypeDemos({
    api: async (url, options) => { requests.push({ url, input: JSON.parse(options.body).input }); return { result: { ok: true } }; },
    getProject: () => project,
    report: (error) => { throw error; },
    select: (selector) => elements.get(selector),
  });
  await clicks.get('#runSpeed')();
  assert.deepEqual(requests[0], { url: '/api/prototypes/suggestConstantSpeed', input: { sourceDurationSec: 4, targetDurationSec: 4, minRate: 0.25, maxRate: 4 } });
  assert.equal(elements.get('#prototypeResult').textContent, '{\n  "ok": true\n}');
});
