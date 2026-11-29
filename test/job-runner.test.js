import test from 'node:test';
import assert from 'node:assert/strict';
import { createJobRunner } from '../src/application/job-runner.js';

function fakeProjects({ project, asset } = {}) {
  const jobs = new Map();
  const state = { project, asset };
  return {
    jobs,
    get(projectId) { return state.project?.projectId === projectId ? structuredClone(state.project) : null; },
    getJob(jobId) { return jobs.has(jobId) ? structuredClone(jobs.get(jobId)) : null; },
    async transitionJob(jobId, status, input = {}) {
      const job = jobs.get(jobId);
      if (!job || ['completed', 'failed', 'cancelled'].includes(job.status)) return { error: 'JOB_TERMINAL' };
      job.status = status;
      if (status === 'completed') Object.assign(job, { result: input.result, progress: 1 });
      if (status === 'failed') job.error = input.error;
      return structuredClone(job);
    },
    async completeAnalysisJob(jobId, result, revision) {
      const job = jobs.get(jobId);
      if (job.status === 'cancelled') return { error: 'JOB_CANCELLED' };
      job.status = 'completed'; job.result = structuredClone(result); job.baseRevision = revision;
      return { job: structuredClone(job), advisory: null };
    },
  };
}

const project = { projectId: 'prj_test', revision: 3, assets: [{ assetId: 'ast_video', kind: 'video', storageName: 'ast_video.mp4', streams: [] }], timeline: { tracks: [] } };

test('job runner completes analysis through the atomic store completion method', async () => {
  const projects = fakeProjects({ project, asset: project.assets[0] });
  const job = { jobId: 'job_analysis', projectId: project.projectId, kind: 'analyze', status: 'queued', input: { assetId: 'ast_video', baseRevision: 3 } };
  projects.jobs.set(job.jobId, structuredClone(job));
  let analyzedAsset;
  const runner = createJobRunner({ projects, analyzer: { async analyze(input) { analyzedAsset = input.asset; return { methodVersion: 'test', validation: { complete: true }, recommendation: { actionable: false } }; } }, renderer: { cancel() {} } });
  assert.equal(runner.start(job), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(projects.getJob(job.jobId).status, 'completed');
  assert.equal(analyzedAsset.assetId, 'ast_video');
  assert.equal(analyzedAsset.frameRate, undefined);
  assert.equal(projects.getJob(job.jobId).baseRevision, 3);
  assert.equal(runner.runningCount(), 0);
});

test('job cancellation before worker transition cannot be overwritten by late completion', async () => {
  const projects = fakeProjects({ project, asset: project.assets[0] });
  const job = { jobId: 'job_cancel', projectId: project.projectId, kind: 'analyze', status: 'queued', input: { assetId: 'ast_video', baseRevision: 3 } };
  projects.jobs.set(job.jobId, structuredClone(job));
  let resolveAnalysis;
  const analyzer = { analyze: () => new Promise((resolve) => { resolveAnalysis = resolve; }) };
  const renderer = { cancel() {} };
  const runner = createJobRunner({ projects, analyzer, renderer });
  runner.start(job);
  await new Promise((resolve) => setImmediate(resolve));
  const current = projects.jobs.get(job.jobId);
  current.status = 'cancelled';
  runner.cancel(job.jobId);
  resolveAnalysis({ validation: { complete: true }, recommendation: { actionable: false } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(projects.getJob(job.jobId).status, 'cancelled');
  assert.equal(runner.runningCount(), 0);
});

test('job runner close aborts active child work and lets the worker reach failed terminal state', async () => {
  const projects = fakeProjects({ project, asset: project.assets[0] });
  const job = { jobId: 'job_close', projectId: project.projectId, kind: 'render', status: 'queued', input: { revision: project.revision, trackId: 'trk_test' } };
  projects.jobs.set(job.jobId, structuredClone(job));
  let cancelled = false;
  const renderer = { render: ({ signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => { cancelled = true; reject(new Error('aborted')); }, { once: true }); }), cancel() { cancelled = true; } };
  const runner = createJobRunner({ projects, analyzer: {}, renderer });
  runner.start(job);
  await new Promise((resolve) => setImmediate(resolve));
  runner.close();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cancelled, true);
  assert.equal(projects.getJob(job.jobId).status, 'failed');
  assert.equal(runner.runningCount(), 0);
});

test('job runner reports unsupported worker kinds without mutation', async () => {
  const projects = fakeProjects({ project, asset: project.assets[0] });
  const job = { jobId: 'job_mock', projectId: project.projectId, kind: 'agent', status: 'queued', input: {} };
  projects.jobs.set(job.jobId, structuredClone(job));
  const runner = createJobRunner({ projects, analyzer: {}, renderer: { cancel() {} } });
  assert.equal(runner.start(job), false);
  assert.equal(projects.getJob(job.jobId).status, 'queued');
});
