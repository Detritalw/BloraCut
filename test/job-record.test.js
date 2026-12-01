import test from 'node:test';
import assert from 'node:assert/strict';
import { cancelJobRecord, createJobRecord, transitionJobRecord } from '../src/core/projects/job-record.js';

test('Job record creation is idempotent within a project and clones input', () => {
  const state = { jobs: [] };
  const input = { nested: { value: 1 } };
  const first = createJobRecord(state, { projectId: 'prj_a', kind: 'render', idempotencyKey: 'request-1', input });
  input.nested.value = 2;
  const repeated = createJobRecord(state, { projectId: 'prj_a', kind: 'render', idempotencyKey: 'request-1' });
  const otherProject = createJobRecord(state, { projectId: 'prj_b', kind: 'render', idempotencyKey: 'request-1' });

  assert.equal(repeated.jobId, first.jobId);
  assert.equal(first.input.nested.value, 1);
  assert.notEqual(otherProject.jobId, first.jobId);
  assert.equal(state.jobs.length, 2);
});

test('Job record transitions enforce the state machine and append sequenced events', () => {
  const job = createJobRecord({ jobs: [] }, { projectId: 'prj_a', kind: 'render' });
  assert.equal(transitionJobRecord(job, 'completed').error, 'INVALID_JOB_TRANSITION');

  transitionJobRecord(job, 'running', { progress: 2 });
  assert.equal(job.progress, 1);
  assert.equal(job.events.at(-1).sequence, 2);
  transitionJobRecord(job, 'failed', { progress: -1, error: 'x'.repeat(600) });
  assert.equal(job.progress, 0);
  assert.equal(job.error.length, 500);
  assert.equal(job.events.at(-1).sequence, 3);
  assert.equal(transitionJobRecord(job, 'running').error, 'JOB_TERMINAL');
});

test('Job cancellation is idempotent and terminal states remain unchanged', () => {
  const job = createJobRecord({ jobs: [] }, { projectId: 'prj_a', kind: 'render' });
  cancelJobRecord(job);
  const sequence = job.sequence;
  cancelJobRecord(job);
  assert.equal(job.status, 'cancelled');
  assert.equal(job.sequence, sequence);
  assert.equal(job.events.at(-1).type, 'cancelled');
});
