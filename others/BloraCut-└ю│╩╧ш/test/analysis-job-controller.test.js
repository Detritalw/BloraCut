import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnalysisJobController } from '../src/web/analysis/job-controller.js';
import { FakeEventSource } from './helpers/event-source.js';

test('analysis job controller reports SSE transitions and closes terminal streams', async () => {
  const statuses = [];
  const results = [];
  const controller = createAnalysisJobController({
    api: async () => ({ job: { jobId: 'job_analysis', status: 'queued' } }),
    onStatus: (job, eventId) => statuses.push([job.status, eventId]),
    onResult: (result) => results.push(result),
    EventSourceClass: FakeEventSource,
  });
  await controller.start({ projectId: 'prj_one', assetId: 'ast_one' });
  FakeEventSource.current.dispatch('completed', { jobId: 'job_analysis', status: 'completed', result: { sampleCount: 3 } });
  assert.deepEqual(statuses, [['queued', ''], ['completed', '2']]);
  assert.deepEqual(results, [{ sampleCount: 3 }]);
  assert.equal(FakeEventSource.current.closed, true);
  assert.equal(controller.activeJobId(), null);
});

test('analysis job controller ignores submit responses arriving after reset', async () => {
  let resolveSubmit;
  const statuses = [];
  const controller = createAnalysisJobController({
    api: () => new Promise((resolve) => { resolveSubmit = resolve; }),
    onStatus: (job) => statuses.push(job.status),
    EventSourceClass: FakeEventSource,
  });
  const pending = controller.start({ projectId: 'prj_one', assetId: 'ast_one' });
  controller.reset();
  resolveSubmit({ job: { jobId: 'job_late', status: 'queued' } });
  assert.equal(await pending, null);
  assert.deepEqual(statuses, []);
  assert.equal(controller.activeJobId(), null);
});

test('analysis job controller prevents duplicate submissions while the first is pending', async () => {
  let resolveSubmit;
  let submitCount = 0;
  const controller = createAnalysisJobController({
    api: () => { submitCount += 1; return new Promise((resolve) => { resolveSubmit = resolve; }); },
    EventSourceClass: FakeEventSource,
  });
  const pending = controller.start({ projectId: 'prj_one', assetId: 'ast_one' });
  assert.equal(await controller.start({ projectId: 'prj_one', assetId: 'ast_one' }), null);
  assert.equal(submitCount, 1);
  resolveSubmit({ job: { jobId: 'job_single', status: 'queued' } });
  assert.equal((await pending).jobId, 'job_single');
  controller.reset();
});

test('analysis job controller falls back to polling after SSE errors', async () => {
  const calls = [];
  const statuses = [];
  const controller = createAnalysisJobController({
    api: async (url) => {
      calls.push(url);
      if (url === '/api/jobs') return { job: { jobId: 'job_poll', status: 'queued' } };
      return { job: { jobId: 'job_poll', status: 'failed', error: 'decode failure' } };
    },
    onStatus: (job) => statuses.push(job.status),
    EventSourceClass: FakeEventSource,
  });
  await controller.start({ projectId: 'prj_one', assetId: 'ast_one' });
  await FakeEventSource.current.onerror();
  assert.deepEqual(calls, ['/api/jobs', '/api/jobs/job_poll']);
  assert.deepEqual(statuses, ['queued', 'failed']);
  assert.equal(FakeEventSource.current.closed, true);
  assert.equal(controller.activeJobId(), null);
});
