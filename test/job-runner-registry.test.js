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
