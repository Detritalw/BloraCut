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
