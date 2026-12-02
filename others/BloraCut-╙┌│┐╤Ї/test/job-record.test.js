import test from 'node:test';
import assert from 'node:assert/strict';
import { cancelJobRecord, createJobRecord, transitionJobRecord } from '../src/core/projects/job-record.js';

test('Job record creation is idempotent within a project and clones input', () => {
  const state = { jobs: [] };
  const input = { nested: { value: 1 } };
  const first = createJobRecord(state, { projectId: 'prj_a', kind: 'render', idempotencyKey: 'request-1', input });
  input.nested.value = 2;
  const repeated = createJobRecord(state, { projectId: 'prj_a', kind: 'render', idempotencyKey: 'request-1', input: { nested: { value: 1 } } });
  const otherProject = createJobRecord(state, { projectId: 'prj_b', kind: 'render', idempotencyKey: 'request-1' });

  assert.equal(repeated.jobId, first.jobId);
  assert.equal(first.input.nested.value, 1);
  assert.notEqual(otherProject.jobId, first.jobId);
  assert.equal(state.jobs.length, 2);
});

test('Job record idempotency conflicts reject before appending a record', () => {
  const state = { jobs: [] };
  const first = createJobRecord(state, { projectId: 'prj_a', kind: 'render', idempotencyKey: 'request-1', input: { revision: 1 } });
  const before = structuredClone(state);

  assert.deepEqual(createJobRecord(state, { projectId: 'prj_a', kind: 'analyze', idempotencyKey: 'request-1', input: { revision: 1 } }), { error: 'IDEMPOTENCY_KEY_CONFLICT' });
  assert.deepEqual(createJobRecord(state, { projectId: 'prj_a', kind: 'render', idempotencyKey: 'request-1', input: { revision: 2 } }), { error: 'IDEMPOTENCY_KEY_CONFLICT' });
  assert.deepEqual(state, before);
  assert.equal(state.jobs[0].jobId, first.jobId);
});

test('Job record creation rejects malformed inputs without appending records', () => {
  const state = { jobs: [] };
  for (const input of [null, [], {}, { projectId: 'prj_a' }, { projectId: 'prj_a', kind: 'render', input: [] }, { projectId: 'prj_a', kind: 'render', idempotencyKey: 'bad key' }]) {
    assert.deepEqual(createJobRecord(state, input), { error: 'INVALID_JOB' });
    assert.deepEqual(state.jobs, []);
  }
});

test('Job record transitions enforce the state machine and append sequenced events', () => {
  const job = createJobRecord({ jobs: [] }, { projectId: 'prj_a', kind: 'render' });
  assert.equal(transitionJobRecord(job, 'completed').error, 'INVALID_JOB_TRANSITION');

  assert.equal(transitionJobRecord(job, 'running', { progress: 2 }).error, 'INVALID_JOB_PROGRESS');
  assert.equal(job.status, 'queued');
  transitionJobRecord(job, 'running', { progress: 0.05 });
  assert.equal(job.progress, 0.05);
  assert.equal(job.events.at(-1).sequence, 2);
  assert.equal(transitionJobRecord(job, 'failed').error, 'INVALID_JOB_ERROR');
  assert.equal(job.status, 'running');
  transitionJobRecord(job, 'failed', { error: 'x'.repeat(600) });
  assert.equal(job.error.length, 500);
  assert.equal(job.events.at(-1).sequence, 3);
  assert.equal(transitionJobRecord(job, 'running').error, 'JOB_TERMINAL');
});

test('Job transitions reject non-finite progress and uncloneable results atomically', () => {
  const job = createJobRecord({ jobs: [] }, { projectId: 'prj_a', kind: 'render' });
  const before = structuredClone(job);
  for (const progress of [Infinity, NaN, -0.01, 1.01]) {
    assert.equal(transitionJobRecord(job, 'running', { progress }).error, 'INVALID_JOB_PROGRESS');
    assert.deepEqual(job, before);
  }
  assert.equal(transitionJobRecord(job, 'running', { progress: 0.6 }).progress, 0.6);
  const runningSnapshot = structuredClone(job);
  assert.equal(transitionJobRecord(job, 'running', { progress: 0.4 }).error, 'INVALID_JOB_TRANSITION');
  const invalidProgressJob = createJobRecord({ jobs: [] }, { projectId: 'prj_a', kind: 'render' });
  assert.equal(transitionJobRecord(invalidProgressJob, 'running', { progress: 2 }).error, 'INVALID_JOB_PROGRESS');
  assert.equal(invalidProgressJob.status, 'queued');
  assert.equal(transitionJobRecord(job, 'completed', { result: { value: () => {} } }).error, 'INVALID_JOB_RESULT');
  assert.deepEqual(job, runningSnapshot);
  assert.equal(transitionJobRecord(job, 'completed', { result: [] }).error, 'INVALID_JOB_RESULT');
  assert.deepEqual(job, runningSnapshot);
  assert.equal(transitionJobRecord(job, 'failed', { result: { value: true } }).error, 'INVALID_JOB_RESULT');
  assert.deepEqual(job, runningSnapshot);
  assert.equal(transitionJobRecord(job, 'completed', { error: 'unexpected' }).error, 'INVALID_JOB_ERROR');
  assert.deepEqual(job, runningSnapshot);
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

test('Job transitions and cancellation reject sequence exhaustion atomically', () => {
  const job = createJobRecord({ jobs: [] }, { projectId: 'prj_a', kind: 'render' });
  job.sequence = Number.MAX_SAFE_INTEGER - 1;
  job.events[0].sequence = job.sequence;
  const before = structuredClone(job);
  assert.equal(transitionJobRecord(job, 'running').error, 'JOB_SEQUENCE_EXHAUSTED');
  assert.deepEqual(job, before);
  assert.equal(cancelJobRecord(job).error, 'JOB_SEQUENCE_EXHAUSTED');
  assert.deepEqual(job, before);
});

test('starting a Job preserves one event sequence for interruption recovery', () => {
  const job = createJobRecord({ jobs: [] }, { projectId: 'prj_a', kind: 'render' });
  job.sequence = Number.MAX_SAFE_INTEGER - 2;
  job.events[0].sequence = job.sequence;
  const before = structuredClone(job);

  assert.equal(transitionJobRecord(job, 'running').error, 'JOB_SEQUENCE_EXHAUSTED');
  assert.deepEqual(job, before);
});
