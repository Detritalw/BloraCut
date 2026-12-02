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

test('jobs route rejects an empty project filter instead of returning the unscoped list', async () => {
  let listed = false;
  const route = registerJobRoutes({
    projects: { listJobs() { listed = true; return []; } },
    jobRunner: {}, jobWorkflow: {}, readJson: async () => ({}),
    sendJson: (_response, status, body) => ({ status, body }),
    sendError: (_response, status, code, message) => ({ status, code, message }),
  });
  const response = await route({ method: 'GET' }, {}, new URL('http://localhost/api/jobs?projectId='));
  assert.deepEqual(response, { status: 400, code: 'INVALID_PROJECT_ID', message: 'projectId 查询参数不能为空。' });
  assert.equal(listed, false);
});
