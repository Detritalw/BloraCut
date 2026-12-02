import test from 'node:test';
import assert from 'node:assert/strict';
import { getJobEventsRecord } from '../src/core/projects/job-events.js';

test('job event projection filters sequence and excludes nested event history', () => {
  const job = { jobId: 'job_events', status: 'running', sequence: 2, events: [
    { sequence: 1, type: 'snapshot' },
    { sequence: 2, type: 'running' },
  ] };
  const events = getJobEventsRecord(job, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'running');
  assert.equal(events[0].job.events, undefined);
  assert.equal(job.events.length, 2);
});

test('job event projection rejects invalid cursors explicitly', () => {
  const job = { jobId: 'job_events', sequence: 1, events: [{ sequence: 1, type: 'snapshot' }] };
  for (const cursor of [-1, 1.5, Infinity, NaN, '1']) {
    assert.deepEqual(getJobEventsRecord(job, cursor), { error: 'INVALID_EVENT_SEQUENCE' });
  }
});

test('job event projection returns detached snapshots without cloning full event history per event', () => {
  const job = { jobId: 'job_events', status: 'running', sequence: 3, input: { value: 1 }, events: [
    { sequence: 1, type: 'snapshot', jobData: { marker: 1 } },
    { sequence: 2, type: 'progress', progress: 0.5 },
    { sequence: 3, type: 'running' },
  ] };
  const events = getJobEventsRecord(job);
  assert.equal(events.length, 3);
  assert.equal(events[0].job.events, undefined);
  assert.notEqual(events[0].job, events[1].job);
  assert.notEqual(events[0], job.events[0]);
  events[0].job.input.value = 2;
  events[0].jobData.marker = 2;
  assert.equal(events[1].job.input.value, 1);
  assert.equal(job.events[0].jobData.marker, 1);
  assert.equal(job.input.value, 1);
});
