import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectStore } from '../src/core/projects.js';

function transientLoadFailure() {
  let loadCount = 0;
  const persistence = {
    async load() {
      loadCount += 1;
      if (loadCount === 1) throw new Error('temporary read failure');
      return { state: { schemaVersion: 1, projects: [], jobs: [] }, changed: false };
    },
    async save() {},
  };
  return { persistence, getLoadCount: () => loadCount };
}

test('failed initialization can be retried and queued mutations recover', async () => {
  const { persistence, getLoadCount } = transientLoadFailure();
  const store = createProjectStore({ persistence });

  const firstAttempt = store.create({ name: 'First attempt' });
  const queuedRetry = store.create({ name: 'Retry' });
  await assert.rejects(firstAttempt, /temporary read failure/);
  const created = await queuedRetry;

  assert.equal(getLoadCount(), 2);
  assert.equal(created.name, 'Retry');
  assert.deepEqual(store.list().map((project) => project.name), ['Retry']);
});

test('concurrent ready callers share a failed attempt and a later caller retries', async () => {
  const { persistence, getLoadCount } = transientLoadFailure();
  const store = createProjectStore({ persistence });
  const attempts = await Promise.allSettled([store.ready(), store.ready()]);

  assert.deepEqual(attempts.map(({ status }) => status), ['rejected', 'rejected']);
  await store.ready();
  assert.equal(getLoadCount(), 2);
});

test('initialization publishes recovered state only after saving it', async () => {
  const recovered = { schemaVersion: 1, projects: [{ projectId: 'prj_recovered' }], jobs: [] };
  let saveCount = 0;
  const store = createProjectStore({ persistence: {
    async load() { return { state: recovered, changed: true }; },
    async save() {
      saveCount += 1;
      assert.deepEqual(store.list(), []);
      if (saveCount === 1) throw new Error('recovery write failed');
    },
  } });
  await assert.rejects(store.ready(), /recovery write failed/);
  assert.deepEqual(store.list(), []);
  await store.ready();
  assert.deepEqual(store.list(), recovered.projects);
});
