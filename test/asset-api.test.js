import test from 'node:test';
import assert from 'node:assert/strict';
import { withApp, post } from './helpers/app.js';

test('asset deletion removes unreferenced metadata', async () => {
  await withApp(async (base) => {
    const { project } = await (await post(base, '/api/projects', { name: 'delete asset' })).json();
    const { asset } = await (await post(base, `/api/projects/${project.projectId}/assets`, { kind: 'video', displayName: 'demo.mp4' })).json();
    const removed = await fetch(`${base}/api/projects/${project.projectId}/assets/${asset.assetId}`, { method: 'DELETE' });
    assert.equal(removed.status, 200);
    const missing = await fetch(`${base}/api/projects/${project.projectId}/assets`);
    assert.equal((await missing.json()).assets.length, 0);
  });
});
