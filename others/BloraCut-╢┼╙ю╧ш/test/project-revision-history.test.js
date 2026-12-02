import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistoryOperations } from '../src/core/projects/history.js';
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

test('undo and redo refuse revision exhaustion without moving history', async () => {
  const project = {
    projectId: 'prj_limit',
    revision: Number.MAX_SAFE_INTEGER - 1,
    timeline: { tracks: [] },
    history: [{ tracks: [{ trackId: 'trk_old', kind: 'video', clips: [] }] }],
    redoStack: [{ tracks: [] }],
  };
  const operations = createHistoryOperations({
    getProject: () => project,
    mutate: (operation) => operation(),
    clone: structuredClone,
  });
  const before = structuredClone(project);
  assert.equal((await operations.undo(project.projectId, project.revision)).error, 'REVISION_EXHAUSTED');
  assert.equal((await operations.redo(project.projectId, project.revision)).error, 'REVISION_EXHAUSTED');
  assert.deepEqual(project, before);
});

test('undo and redo append sequenced audit records at the resulting revisions', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'history audit' });
    const changed = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const undone = await store.undo(project.projectId, changed.project.revision);
    const redone = await store.redo(project.projectId, undone.project.revision);

    assert.deepEqual(redone.project.auditLog.map(({ sequence, type, revision }) => ({ sequence, type, revision })), [
      { sequence: 1, type: 'timeline.operation', revision: 1 },
      { sequence: 2, type: 'timeline.undo', revision: 2 },
      { sequence: 3, type: 'timeline.redo', revision: 3 },
    ]);
  });
});

test('undo and redo reject malformed snapshots atomically', async () => {
  const project = {
    projectId: 'prj_bad_history',
    revision: 2,
    timeline: { tracks: [] },
    history: [{ tracks: [{ trackId: 'trk_bad', kind: 'other', clips: [] }] }],
    redoStack: [{ tracks: 'invalid' }],
  };
  const operations = createHistoryOperations({
    getProject: () => project,
    mutate: (operation) => operation(),
    clone: structuredClone,
  });
  const before = structuredClone(project);

  assert.equal((await operations.undo(project.projectId, 2)).error, 'INVALID_HISTORY_SNAPSHOT');
  assert.deepEqual(project, before);
  assert.equal((await operations.redo(project.projectId, 2)).error, 'INVALID_HISTORY_SNAPSHOT');
  assert.deepEqual(project, before);
});

test('undo refuses to restore a clip whose asset has since been deleted', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'Deleted asset history' });
    const asset = await store.addAsset(project.projectId, { kind: 'video', displayName: 'Clip.mp4' });
    const track = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const added = await store.applyOperation(project.projectId, 1, {
      op: 'clip.add', trackId: track.project.timeline.tracks[0].trackId, assetId: asset.assetId,
    });
    await store.applyOperation(project.projectId, 2, {
      op: 'clip.remove', clipId: added.project.timeline.tracks[0].clips[0].clipId,
    });
    await store.removeAsset(project.projectId, asset.assetId);
    const before = store.get(project.projectId);
    assert.equal((await store.undo(project.projectId, before.revision)).error, 'INVALID_HISTORY_SNAPSHOT');
    assert.deepEqual(store.get(project.projectId), before);
  });
});
