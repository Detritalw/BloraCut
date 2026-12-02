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

test('created and completed jobs round-trip through file persistence', async () => {
  await withProjectStore(async (store, filePath) => {
    const project = await store.create({ name: 'Job persistence' });
    const created = await store.createJob({ projectId: project.projectId, kind: 'render' });
    await store.transitionJob(created.jobId, 'running', { progress: 0.1 });
    await store.transitionJob(created.jobId, 'completed', { result: { filename: 'render.mp4' } });

    const reloaded = createProjectStore({ filePath });
    await reloaded.ready();
    assert.deepEqual(reloaded.getJob(created.jobId), store.getJob(created.jobId));
  });
});

test('store exposes only committed state while persistence is pending', async () => {
  let finishSave;
  const persistence = {
    async load() { return { state: { schemaVersion: 1, projects: [], jobs: [] }, changed: false }; },
    save() { return new Promise((resolve) => { finishSave = resolve; }); },
  };
  const store = createProjectStore({ persistence });
  await store.ready();

  const pendingCreate = store.create({ name: 'Pending' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(store.list(), []);

  finishSave();
  const created = await pendingCreate;
  assert.equal(store.get(created.projectId).name, 'Pending');
});

test('mutations wait for initialization and concurrent ready calls share one load', async () => {
  let finishLoad;
  let loadCount = 0;
  const persistence = {
    load() {
      loadCount += 1;
      return new Promise((resolve) => {
        finishLoad = () => resolve({
          state: { schemaVersion: 1, projects: [{ projectId: 'existing', name: 'Existing' }], jobs: [] },
          changed: false,
        });
      });
    },
    async save() {},
  };
  const store = createProjectStore({ persistence });
  const firstReady = store.ready();
  const secondReady = store.ready();
  const pendingCreate = store.create({ name: 'New' });

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(loadCount, 1);
  assert.deepEqual(store.list(), []);
  finishLoad();
  await Promise.all([firstReady, secondReady]);

  const created = await pendingCreate;
  assert.deepEqual(store.list().map((project) => project.name), ['Existing', 'New']);
  assert.equal(created.name, 'New');
});

test('first mutation initializes persistence before writing even without an explicit ready call', async () => {
  let loadCount = 0;
  const persistence = {
    async load() {
      loadCount += 1;
      return {
        state: { schemaVersion: 1, projects: [{ projectId: 'existing', name: 'Existing' }], jobs: [] },
        changed: false,
      };
    },
    async save() {},
  };
  const store = createProjectStore({ persistence });

  const created = await store.create({ name: 'Created' });
  await store.ready();
  assert.equal(loadCount, 1);
  assert.deepEqual(store.list().map((project) => project.name), ['Existing', 'Created']);
  assert.equal(created.name, 'Created');
});

test('failed persistence leaves the previous state intact', async () => {
  const persistence = {
    async load() { return { state: { schemaVersion: 1, projects: [], jobs: [] }, changed: false }; },
    async save() { throw new Error('disk unavailable'); },
  };
  const store = createProjectStore({ persistence });
  await store.ready();

  await assert.rejects(store.create({ name: 'Not saved' }), /disk unavailable/);
  assert.deepEqual(store.list(), []);
});

test('a failed mutation does not poison later queued drafts', async () => {
  let saveCount = 0;
  const persistence = {
    async load() { return { state: { schemaVersion: 1, projects: [], jobs: [] }, changed: false }; },
    async save() {
      saveCount += 1;
      if (saveCount === 2) throw new Error('disk unavailable');
    },
  };
  const store = createProjectStore({ persistence });
  const project = await store.create({ name: 'Queue recovery' });

  await assert.rejects(store.addAsset(project.projectId, { kind: 'video', displayName: 'unsaved.mp4' }), /disk unavailable/);
  assert.deepEqual(store.get(project.projectId).assets, []);

  const result = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
  assert.equal(result.project.revision, 1);
  assert.equal(result.project.timeline.tracks.length, 1);
  assert.deepEqual(result.project.assets, []);
});

test('queued mutations commit in order after the active save completes', async () => {
  const savedSnapshots = [];
  let releaseFirstSave;
  const persistence = {
    async load() { return { state: { schemaVersion: 1, projects: [], jobs: [] }, changed: false }; },
    async save(snapshot) {
      savedSnapshots.push(snapshot);
      if (savedSnapshots.length === 1) await new Promise((resolve) => { releaseFirstSave = resolve; });
    },
  };
  const store = createProjectStore({ persistence });
  await store.ready();

  const first = store.create({ name: 'First' });
  await new Promise((resolve) => setImmediate(resolve));
  const second = store.create({ name: 'Second' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(savedSnapshots.length, 1);
  assert.deepEqual(store.list(), []);

  releaseFirstSave();
  await Promise.all([first, second]);
  assert.deepEqual(store.list().map((project) => project.name), ['First', 'Second']);
  assert.deepEqual(savedSnapshots.map((snapshot) => snapshot.projects.map((project) => project.name)), [['First'], ['First', 'Second']]);
});

test('a queued save failure does not leak its draft or block the next queued mutation', async () => {
  let releaseFirstSave;
  let saveCount = 0;
  const persistence = {
    async load() { return { state: { schemaVersion: 1, projects: [], jobs: [] }, changed: false }; },
    async save(snapshot) {
      saveCount += 1;
      if (saveCount === 1) await new Promise((resolve) => { releaseFirstSave = resolve; });
      if (snapshot.projects.some((project) => project.name === 'Rejected')) throw new Error('disk unavailable');
    },
  };
  const store = createProjectStore({ persistence });
  await store.ready();

  const first = store.create({ name: 'Committed' });
  await new Promise((resolve) => setImmediate(resolve));
  const rejected = store.create({ name: 'Rejected' });
  const third = store.create({ name: 'After failure' });
  assert.deepEqual(store.list(), []);

  releaseFirstSave();
  const committed = await first;
  await assert.rejects(rejected, /disk unavailable/);
  const afterFailure = await third;

  assert.deepEqual(store.list().map((project) => project.name), ['Committed', 'After failure']);
  assert.equal(store.get(committed.projectId).name, 'Committed');
  assert.equal(store.get(afterFailure.projectId).name, 'After failure');
});
