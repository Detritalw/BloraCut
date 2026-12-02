import test from 'node:test';
import assert from 'node:assert/strict';
import { createExportJobController } from '../src/web/export/job-controller.js';
import { FakeEventSource } from './helpers/event-source.js';

test('export job controller submits, reports terminal SSE and closes active stream', async () => {
  const calls = [];
  const progress = [];
  const completed = [];
  const controller = createExportJobController({
    api: async (url, options) => {
      calls.push([url, options]);
      return { job: { jobId: 'job_export', status: 'queued', progress: 0 } };
    },
    onProgress: (job) => progress.push(job.status),
    onFinish: (job) => completed.push(job.status),
    EventSourceClass: FakeEventSource,
  });
  await controller.start({ projectId: 'prj_one', revision: 4, trackId: 'track_one' });
  assert.equal(controller.activeJobId(), 'job_export');
  assert.equal(calls[0][0], '/api/jobs');
  assert.deepEqual(JSON.parse(calls[0][1].body), { projectId: 'prj_one', kind: 'render', revision: 4, trackId: 'track_one' });
  const job = { jobId: 'job_export', status: 'completed', progress: 1, result: { filename: 'render.mp4' } };
  FakeEventSource.current.dispatch('completed', job);
  assert.deepEqual(progress, ['queued', 'completed']);
  assert.deepEqual(completed, ['completed']);
  assert.equal(FakeEventSource.current.closed, true);
  assert.equal(controller.activeJobId(), null);
});

test('export job controller cancel uses job endpoint and completes terminal jobs', async () => {
  const calls = [];
  const completed = [];
  const controller = createExportJobController({
    api: async (url, options) => {
      calls.push([url, options]);
      if (url === '/api/jobs') return { job: { jobId: 'job_cancel', status: 'queued' } };
      return { job: { jobId: 'job_cancel', status: 'cancelled' } };
    },
    onFinish: (job) => completed.push(job.status),
    EventSourceClass: FakeEventSource,
  });
  await controller.start({ projectId: 'prj_one', revision: 1, trackId: 'track_one' });
  await controller.cancel();
  assert.equal(calls[1][0], '/api/jobs/job_cancel/cancel');
  assert.equal(calls[1][1].method, 'POST');
  assert.deepEqual(completed, ['cancelled']);
  assert.equal(controller.activeJobId(), null);
});

test('export job controller ignores a late submit response after close', async () => {
  let resolveSubmit;
  const progress = [];
  const controller = createExportJobController({
    api: () => new Promise((resolve) => { resolveSubmit = resolve; }),
    onProgress: (job) => progress.push(job),
    EventSourceClass: FakeEventSource,
  });
  const pending = controller.start({ projectId: 'prj_one', revision: 1, trackId: 'track_one' });
  assert.equal(await controller.start({ projectId: 'prj_one', revision: 1, trackId: 'track_one' }), null);
  controller.close();
  resolveSubmit({ job: { jobId: 'job_late', status: 'queued' } });
  assert.equal(await pending, null);
  assert.deepEqual(progress, []);
  assert.equal(controller.activeJobId(), null);
});

test('export job controller ignores a late cancellation response after close', async () => {
  let resolveCancel;
  const progress = [];
  const controller = createExportJobController({
    api: async (url) => url === '/api/jobs'
      ? { job: { jobId: 'job_cancel_late', status: 'queued' } }
      : new Promise((resolve) => { resolveCancel = resolve; }),
    onProgress: (job) => progress.push(job.status),
    EventSourceClass: FakeEventSource,
  });
  await controller.start({ projectId: 'prj_one', revision: 1, trackId: 'track_one' });
  const pending = controller.cancel();
  controller.close();
  resolveCancel({ job: { jobId: 'job_cancel_late', status: 'cancelled' } });
  assert.equal(await pending, null);
  assert.deepEqual(progress, ['queued']);
  assert.equal(controller.activeJobId(), null);
});
