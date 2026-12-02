import test from 'node:test';
import assert from 'node:assert/strict';
import { createJobRunner } from '../src/application/job-runner.js';
import { fakeProjects, runnerProject, tickRunner } from './helpers/job-runner.js';

test('job runner reports unsupported worker kinds without mutation', () => {
  const projects = fakeProjects({ project: runnerProject });
  const job = { jobId: 'job_mock', projectId: runnerProject.projectId, kind: 'agent', status: 'queued', input: {} };
  projects.jobs.set(job.jobId, structuredClone(job));
  const runner = createJobRunner({ projects, workers: {} });
  assert.equal(runner.start(job), false);
  assert.equal(projects.getJob(job.jobId).status, 'queued');
});

test('closed job runner rejects new work and closes idempotently', () => {
  const projects = fakeProjects({ project: runnerProject });
  const job = { jobId: 'job_closed', projectId: runnerProject.projectId, kind: 'custom', status: 'queued', input: {} };
  projects.jobs.set(job.jobId, structuredClone(job));
  const runner = createJobRunner({ projects, workers: { custom: { run() { assert.fail('closed runner started a worker'); } } } });

  runner.close();
  runner.close();
  assert.equal(runner.start(job), false);
  assert.equal(projects.getJob(job.jobId).status, 'queued');
});

test('job runner starts independently registered job kinds', async () => {
  const projects = fakeProjects({ project: runnerProject });
  const job = { jobId: 'job_custom', projectId: runnerProject.projectId, kind: 'custom', status: 'queued', input: {} };
  projects.jobs.set(job.jobId, structuredClone(job));
  let called = false;
  const runner = createJobRunner({ projects, workers: { custom: { async run() { called = true; } } } });
  assert.equal(runner.start(job), true);
  await tickRunner();
  assert.equal(called, true);
  assert.equal(runner.runningCount(), 0);
});

test('worker failure mapper exceptions become a safe terminal failure', async () => {
  const projects = fakeProjects({ project: runnerProject });
  const job = { jobId: 'job_mapper_error', projectId: runnerProject.projectId, kind: 'custom', status: 'queued', input: {} };
  projects.jobs.set(job.jobId, structuredClone(job));
  const runner = createJobRunner({ projects, workers: { custom: {
    async run() { throw new Error('private detail'); },
    failure() { throw new Error('mapper failure'); },
  } } });
  runner.start(job);
  await tickRunner();
  assert.equal(projects.getJob(job.jobId).status, 'failed');
  assert.equal(projects.getJob(job.jobId).error, 'JOB_FAILED: 任务执行失败。');
});

test('failure persistence errors are logged and do not leak a background rejection', async () => {
  const logs = [];
  const projects = fakeProjects({ project: runnerProject });
  const job = { jobId: 'job_failure_store', projectId: runnerProject.projectId, kind: 'custom', status: 'queued', input: {} };
  projects.jobs.set(job.jobId, structuredClone(job));
  const transition = projects.transitionJob.bind(projects);
  projects.transitionJob = async (jobId, status, options) => {
    if (status === 'failed') throw new Error('disk unavailable');
    return transition(jobId, status, options);
  };
  const runner = createJobRunner({
    projects,
    logger: { error: (entry) => logs.push(entry) },
    workers: { custom: { async run() { throw new Error('worker failed'); } } },
  });

  assert.equal(runner.start(job), true);
  await tickRunner();
  assert.equal(runner.runningCount(), 0);
  assert.deepEqual(logs.map((entry) => entry.event), ['job.failure.transition_failed']);
});
