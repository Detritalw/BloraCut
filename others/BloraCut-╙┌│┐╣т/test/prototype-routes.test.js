import test from 'node:test';
import assert from 'node:assert/strict';
import { withApp, post } from './helpers/app.js';

test('group prototype API is read-only with respect to stored project revisions', async () => {
  await withApp(async (base) => {
    const { project } = await (await post(base, '/api/projects', { name: 'prototype read only' })).json();
    const before = (await (await fetch(`${base}/api/projects/${project.projectId}`)).json()).project;
    const result = await post(base, '/api/prototypes/recommendLook', { input: { brightness: 0.2, saturation: 0.1, contrast: 0.9, temperature: 0 } });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).result.actionable, true);
    const after = (await (await fetch(`${base}/api/projects/${project.projectId}`)).json()).project;
    assert.equal(after.revision, before.revision);
    assert.deepEqual(after.timeline, before.timeline);
    assert.deepEqual(after.proposals, before.proposals);
    assert.equal((await post(base, '/api/prototypes/nonexistent', { input: {} })).status, 404);
    const evaluated = await post(base, '/api/prototypes/evaluateEffectStack', {
      args: [[{ effectId: 'fx_demo', type: 'vignette', params: { amount: 0.25 } }], 1, { target: 'export' }],
    });
    assert.equal(evaluated.status, 200);
    const evaluation = (await evaluated.json()).result;
    assert.equal(evaluation.effects[0].params.amount, 0.25);
    assert.deepEqual(evaluation.capabilities.degraded.map(({ effectId, reason }) => `${effectId}:${reason}`), ['fx_demo:UNSUPPORTED_CAPABILITY']);
    const definitions = await post(base, '/api/prototypes/listEffectDefinitions', { input: {} });
    assert.equal(definitions.status, 200);
    assert.ok((await definitions.json()).result.length >= 6);
  });
});
