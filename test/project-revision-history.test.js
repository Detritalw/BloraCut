import test from 'node:test';
import assert from 'node:assert/strict';
import { withProjectStore } from './helpers/project-store.js';

test('optimistic revision prevents stale writes and new changes clear redo', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'Cut' });
    const first = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const stale = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'audio' });
    assert.equal(stale.error, 'REVISION_CONFLICT');
    await store.undo(project.projectId, first.project.revision);
    const changed = await store.applyOperation(project.projectId, 2, { op: 'track.add', kind: 'audio' });
    assert.equal((await store.redo(project.projectId, changed.project.revision)).error, 'NOTHING_TO_REDO');
  });
});

test('failed timeline operation leaves revision and persisted content unchanged', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'Cut' });
    const before = store.get(project.projectId);
    const result = await store.applyOperation(project.projectId, 0, { op: 'clip.add', trackId: 'trk_missing', assetId: 'ast_missing' });
    assert.equal(result.error, 'TRACK_NOT_FOUND');
    assert.deepEqual(store.get(project.projectId), before);
  });
});
