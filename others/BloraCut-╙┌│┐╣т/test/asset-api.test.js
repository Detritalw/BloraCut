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

test('asset upload removes imported media when ProjectStore rejects its record', async () => {
  const imported = [];
  const media = {
    supportsFilename: () => true,
    async importStream() {
      const record = { assetId: 'ast_deadbeef', storageName: 'ast_deadbeef.mp4', kind: 'video' };
      imported.push(record.storageName);
      return record;
    },
    async removeAsset(storageName) { imported.splice(imported.indexOf(storageName), 1); },
  };
  await withApp(async (base, { projects }) => {
    const { project } = await (await post(base, '/api/projects', { name: 'reject imported media' })).json();
    projects.addImportedAsset = async () => ({ error: 'INVALID_ASSET' });
    const response = await fetch(`${base}/api/projects/${project.projectId}/assets/upload`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'clip.mp4' },
      body: Buffer.from('video bytes'),
    });

    assert.equal(response.status, 422);
    assert.equal((await response.json()).error.code, 'INVALID_ASSET');
    assert.deepEqual(imported, []);
    assert.deepEqual(projects.get(project.projectId).assets, []);
  }, { media });
});

test('asset upload removes imported media when ProjectStore persistence fails', async () => {
  const removed = [];
  const media = {
    supportsFilename: () => true,
    async importStream() { return { assetId: 'ast_deadbeef', storageName: 'ast_deadbeef.mp4', kind: 'video' }; },
    async removeAsset(storageName) { removed.push(storageName); },
  };
  await withApp(async (base, { projects }) => {
    const { project } = await (await post(base, '/api/projects', { name: 'failed asset persistence' })).json();
    projects.addImportedAsset = async () => { throw new Error('disk unavailable'); };
    const response = await fetch(`${base}/api/projects/${project.projectId}/assets/upload`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'clip.mp4' },
      body: Buffer.from('video bytes'),
    });

    assert.equal(response.status, 500);
    assert.deepEqual(removed, ['ast_deadbeef.mp4']);
    assert.deepEqual(projects.get(project.projectId).assets, []);
  }, { media });
});
