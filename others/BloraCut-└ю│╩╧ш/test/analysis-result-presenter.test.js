import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnalysisResultPresenter } from '../src/web/analysis/result-presenter.js';

test('analysis result presenter escapes untrusted text and binds advisory actions', async () => {
  const panel = { hidden: true, innerHTML: '' };
  const calls = [];
  const advisoryReview = {
    async render(result) { calls.push(['render', result]); return '<button>review</button>'; },
    bind(target) { calls.push(['bind', target]); },
  };
  const showResult = createAnalysisResultPresenter({ advisoryReview, select: () => panel });
  const result = {
    schemaVersion: 1,
    sampleCount: 2,
    methodVersion: '<version>',
    samplingTimeBasis: '<basis>',
    sampleFrameIndexes: [1, 3],
    sceneChangeCount: 1,
    metrics: { brightness: 0.4, saturation: 0.2, contrast: 0.5, temperature: -0.25, sharpness: 0.3, noise: 0.1, sceneChange: 0.2 },
    recommendation: {
      presetId: 'vivid-boost',
      presetTitle: '<preset>',
      reasons: ['<reason>'],
      structuredEffects: [{ effectId: 'eff_saturation', type: 'saturation<title>', params: { amount: 0.2 }, keyframes: [] }],
    },
    limitations: ['<limit>'],
  };

  await showResult(result);

  assert.equal(panel.hidden, false);
  assert.match(panel.innerHTML, /&lt;version&gt;/);
  assert.match(panel.innerHTML, /&lt;basis&gt;/);
  assert.match(panel.innerHTML, /&lt;reason&gt;/);
  assert.match(panel.innerHTML, /&lt;limit&gt;/);
  assert.match(panel.innerHTML, /&lt;preset&gt;/);
  assert.match(panel.innerHTML, /saturation&lt;title&gt;/);
  assert.match(panel.innerHTML, /amount=0.200/);
  assert.match(panel.innerHTML, /对比度：0.500/);
  assert.match(panel.innerHTML, /review/);
  assert.deepEqual(calls, [['render', result], ['bind', panel]]);
});