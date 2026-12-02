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
    sampleCount: 2,
    methodVersion: '<version>',
    samplingTimeBasis: '<basis>',
    sampleFrameIndexes: [1, 3],
    metrics: { brightness: 0.4, saturation: 0.2 },
    recommendation: { reasons: ['<reason>'] },
    limitations: ['<limit>'],
  };

  await showResult(result);

  assert.equal(panel.hidden, false);
  assert.match(panel.innerHTML, /&lt;version&gt;/);
  assert.match(panel.innerHTML, /&lt;basis&gt;/);
  assert.match(panel.innerHTML, /&lt;reason&gt;/);
  assert.match(panel.innerHTML, /&lt;limit&gt;/);
  assert.match(panel.innerHTML, /review/);
  assert.deepEqual(calls, [['render', result], ['bind', panel]]);
});
