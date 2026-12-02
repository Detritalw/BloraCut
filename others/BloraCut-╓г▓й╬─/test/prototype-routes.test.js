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
    const keyframe = await post(base, '/api/prototypes/evaluateKeyframes', { args: [[{ time: 0, value: 0 }, { time: 2, value: 1 }], 1] });
    assert.equal(keyframe.status, 200);
    assert.equal((await keyframe.json()).result.value, 0.5);
    const registry = await post(base, '/api/prototypes/listEffectDefinitions', { input: null });
    assert.equal(registry.status, 200);
    assert.ok((await registry.json()).result.length >= 6);
    const effect = await post(base, '/api/prototypes/evaluateEffectParams', { args: [{ effectId: 'fx', type: 'opacity', params: { opacity: 0.5 } }, 0] });
    assert.equal(effect.status, 200);
    assert.equal((await effect.json()).result.values.opacity, 0.5);
    assert.equal((await post(base, '/api/prototypes/nonexistent', { input: {} })).status, 404);
  });
});
