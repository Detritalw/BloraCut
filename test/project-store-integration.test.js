import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectStore } from '../src/core/projects.js';
import { withProjectStore } from './helpers/project-store.js';

test('project, asset, timeline and undo/redo survive store restart', async () => {
  await withProjectStore(async (store, filePath) => {
    const project = await store.create({ name: 'Cut' });
    const asset = await store.addAsset(project.projectId, { kind: 'video', displayName: 'sample.mp4' });
    const track = (await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' })).project;
    const trackId = track.timeline.tracks[0].trackId;
    const clipResult = await store.applyOperation(project.projectId, 1, { op: 'clip.add', trackId, assetId: asset.assetId });
    assert.equal(clipResult.project.revision, 2);
    const undone = await store.undo(project.projectId, 2);
    assert.equal(undone.project.timeline.tracks[0].clips.length, 0);
    const redone = await store.redo(project.projectId, 3);
    assert.equal(redone.project.timeline.tracks[0].clips.length, 1);
    const reloaded = createProjectStore({ filePath });
    await reloaded.ready();
    assert.deepEqual(reloaded.get(project.projectId), redone.project);
  });
});
