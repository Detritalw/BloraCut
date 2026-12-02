import test from 'node:test';
import assert from 'node:assert/strict';
import { withProjectStore } from './helpers/project-store.js';

test('asset deletion checks timeline references inside the shared Store mutation', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'Asset reference' });
    const asset = await store.addAsset(project.projectId, { kind: 'video', displayName: 'sample.mp4' });
    const track = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    await store.applyOperation(project.projectId, track.project.revision, { op: 'clip.add', trackId: track.project.timeline.tracks[0].trackId, assetId: asset.assetId });
    const before = store.get(project.projectId);

    const rejected = await store.removeAsset(project.projectId, asset.assetId);
    assert.equal(rejected.error, 'ASSET_IN_USE');
    assert.deepEqual(store.get(project.projectId), before);

    await store.applyOperation(project.projectId, before.revision, { op: 'clip.remove', clipId: before.timeline.tracks[0].clips[0].clipId });
    const removed = await store.removeAsset(project.projectId, asset.assetId);
    assert.equal(removed.asset.assetId, asset.assetId);
  });
});

test('invalid asset metadata is rejected without changing the project', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'Asset validation' });
    const before = store.get(project.projectId);
    const invalidInputs = [null, [], { kind: 'video', displayName: 42 }, { kind: 'video', displayName: '  ' }, { kind: 'image', displayName: 'still.png', durationSec: 0 }];

    for (const input of invalidInputs) {
      assert.deepEqual(await store.addAsset(project.projectId, input), { error: 'INVALID_ASSET' });
      assert.deepEqual(store.get(project.projectId), before);
    }

    assert.deepEqual(await store.addImportedAsset(project.projectId, { assetId: 'ast_bad', kind: 'video' }), { error: 'INVALID_ASSET' });
    assert.deepEqual(store.get(project.projectId), before);

    const media = { assetId: 'ast_1234-abcd', kind: 'video', displayName: 'clip.mp4', status: 'ready', durationSec: 3, byteSize: 120, mimeType: 'video/mp4', streams: [], storageName: 'ast_other.mp4' };
    assert.deepEqual(await store.addImportedAsset(project.projectId, media), { error: 'INVALID_ASSET' });
    assert.deepEqual(store.get(project.projectId), before);

    const imported = await store.addImportedAsset(project.projectId, { ...media, storageName: `${media.assetId}.mp4` });
    assert.equal(imported.assetId, media.assetId);
    assert.deepEqual(await store.addImportedAsset(project.projectId, { ...media, storageName: `${media.assetId}.mp4` }), { error: 'INVALID_ASSET' });
  });
});
