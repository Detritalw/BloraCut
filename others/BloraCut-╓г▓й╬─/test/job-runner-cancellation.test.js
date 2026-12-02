import test from 'node:test';
import assert from 'node:assert/strict';
import { createJobRunner } from '../src/application/job-runner.js';
import { fakeProjects, runnerProject, tickRunner } from './helpers/job-runner.js';

test('job cancellation before worker completion cannot be overwritten by late completion', async () => {
  const projects = fakeProjects({ project: runnerProject });
  const job = { jobId: 'job_cancel', projectId: runnerProject.projectId, kind: 'analyze', status: 'queued', input: { assetId: 'ast_video', baseRevision: 3 } };
  projects.jobs.set(job.jobId, structuredClone(job));
  let resolveWorker;
  const runner = createJobRunner({ projects, workers: { analyze: { run: () => new Promise((resolve) => { resolveWorker = resolve; }) } } });
  runner.start(job);
  await tickRunner();
  projects.jobs.get(job.jobId).status = 'cancelled';
  runner.cancel(job.jobId);
  resolveWorker();
  await tickRunner();
  assert.equal(projects.getJob(job.jobId).status, 'cancelled');
  assert.equal(runner.runningCount(), 0);
});

test('job cancellation after running transition but before worker invocation prevents worker startup', async () => {
  const projects = fakeProjects({ project: runnerProject });
  const job = { jobId: 'job_cancel_start', projectId: runnerProject.projectId, kind: 'custom', status: 'queued', input: {} };
  projects.jobs.set(job.jobId, structuredClone(job));
  let completeTransition;
  const transition = projects.transitionJob.bind(projects);
  projects.transitionJob = async (...args) => {
    const result = await transition(...args);
    if (args[1] === 'running') await new Promise((resolve) => { completeTransition = resolve; });
    return result;
  };
  let workerStarted = false;
  const runner = createJobRunner({
    projects,
    workers: { custom: { run() { workerStarted = true; } } },
  });

  runner.start(job);
  await tickRunner();
  assert.equal(runner.cancel(job.jobId), true);
  completeTransition();
  await tickRunner();

  assert.equal(workerStarted, false);
  assert.equal(runner.runningCount(), 0);
});

test('job runner does not start a worker when cancellation wins the running transition race', async () => {
  const projects = fakeProjects({ project: runnerProject });
  const job = { jobId: 'job_cancel_race', projectId: runnerProject.projectId, kind: 'custom', status: 'queued', input: {} };
  projects.jobs.set(job.jobId, structuredClone(job));
  projects.transitionJob = async () => ({ error: 'JOB_TERMINAL' });
  let workerStarted = false;
  const runner = createJobRunner({ projects, workers: { custom: { run() { workerStarted = true; } } } });

  runner.start(job);
  await tickRunner();

  assert.equal(workerStarted, false);
  assert.equal(runner.runningCount(), 0);
});

test('job runner close aborts active child work and reaches a failed terminal state', async () => {
  const projects = fakeProjects({ project: runnerProject });
  const job = { jobId: 'job_close', projectId: runnerProject.projectId, kind: 'render', status: 'queued', input: { revision: runnerProject.revision, trackId: 'trk_test' } };
  projects.jobs.set(job.jobId, structuredClone(job));
  let cancelled = false;
  const renderer = { render: ({ signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => { cancelled = true; reject(new Error('aborted')); }, { once: true }); }), cancel() { cancelled = true; } };
  const runner = createJobRunner({ projects, workers: { render: { run: ({ signal }) => renderer.render({ signal }), cancel: renderer.cancel } } });
  runner.start(job);
  await tickRunner();
  runner.close();
  await tickRunner();
  assert.equal(cancelled, true);
  assert.equal(projects.getJob(job.jobId).status, 'failed');
  assert.equal(runner.runningCount(), 0);
});

test('worker cancellation errors do not interrupt runner close', async () => {
  const projects = fakeProjects({ project: runnerProject });
  const jobs = ['one', 'two'].map((id) => ({ jobId: `job_${id}`, projectId: runnerProject.projectId, kind: id, status: 'queued', input: {} }));
  for (const job of jobs) projects.jobs.set(job.jobId, structuredClone(job));
  const workers = Object.fromEntries(jobs.map((job, index) => [job.kind, {
    run: ({ signal }) => new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true })),
    cancel() { if (!index) throw new Error('cancel failed'); },
  }]));
  const runner = createJobRunner({ projects, workers });
  for (const job of jobs) runner.start(job);
  await tickRunner();
  runner.close();
  await tickRunner();
  assert.equal(runner.runningCount(), 0);
});
