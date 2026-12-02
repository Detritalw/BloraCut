import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectStore } from '../src/core/projects.js';
import { withProjectStore } from './helpers/project-store.js';

test('job creation honors project-scoped idempotency keys and lifecycle transitions', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'jobs' });
    const first = await store.createJob({ projectId: project.projectId, kind: 'render', idempotencyKey: 'req-1' });
    const repeated = await store.createJob({ projectId: project.projectId, kind: 'render', idempotencyKey: 'req-1' });
    assert.equal(repeated.jobId, first.jobId);
    const running = await store.transitionJob(first.jobId, 'running', { progress: 0.25 });
    assert.equal(running.sequence, 2);
    assert.equal(running.progress, 0.25);
    const completed = await store.transitionJob(first.jobId, 'completed');
    assert.equal(completed.progress, 1);
    assert.equal((await store.transitionJob(first.jobId, 'failed')).error, 'JOB_TERMINAL');
    assert.equal(store.listJobs(project.projectId).length, 1);
  });
});

test('store rejects jobs for missing projects without persisting them', async () => {
  await withProjectStore(async (store) => {
    assert.deepEqual(await store.createJob({ projectId: 'prj_missing', kind: 'render' }), { error: 'PROJECT_NOT_FOUND' });
    assert.deepEqual(store.listJobs(), []);
  });
});

test('running jobs become failed with a sequenced event after store restart', async () => {
  await withProjectStore(async (store, filePath) => {
    const project = await store.create({ name: 'restart job' });
    const job = await store.createJob({ projectId: project.projectId, kind: 'render' });
    await store.transitionJob(job.jobId, 'running', { progress: 0.4 });
    const restored = createProjectStore({ filePath });
    await restored.ready();
    const result = restored.getJob(job.jobId);
    assert.equal(result.status, 'failed');
    assert.match(result.error, /服务重启/);
    assert.equal(restored.getJobEvents(job.jobId, 2).at(-1).type, 'failed');
  });
});

test('mock job cancellation is idempotent', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'Cut' });
    const job = await store.createJob({ projectId: project.projectId, kind: 'probe' });
    const cancelled = await store.cancelJob(job.jobId);
    assert.equal(cancelled.status, 'cancelled');
    const again = await store.cancelJob(job.jobId);
    assert.equal(again.sequence, cancelled.sequence);
  });
});
