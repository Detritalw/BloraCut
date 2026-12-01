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
