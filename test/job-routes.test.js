import test from 'node:test';
import assert from 'node:assert/strict';
import { registerJobRoutes } from '../src/api/routes/jobs.js';

test('jobs route delegates submission and idempotency key to the workflow', async () => {
  let submission;
  const route = registerJobRoutes({
    projects: { listJobs: () => [] },
    jobRunner: { cancel() {} },
    jobWorkflow: { async submit(input) { submission = input; return { jobId: 'job_test', status: 'queued' }; } },
    readJson: async () => ({ projectId: 'prj_test', kind: 'probe' }),
    sendJson: (_response, status, body) => ({ status, body }),
    sendError: () => assert.fail('unexpected route error'),
  });
  const response = await route({ method: 'POST', headers: { 'idempotency-key': 'request-1' } }, {}, new URL('http://localhost/api/jobs'));
  assert.deepEqual(submission, { body: { projectId: 'prj_test', kind: 'probe' }, idempotencyKey: 'request-1' });
  assert.deepEqual(response, { status: 202, body: { job: { jobId: 'job_test', status: 'queued' } } });
});
