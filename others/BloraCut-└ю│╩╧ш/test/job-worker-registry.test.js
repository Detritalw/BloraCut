import test from 'node:test';
import assert from 'node:assert/strict';
import { AnalysisError } from '../src/core/analyzer/errors.js';
import { RenderError } from '../src/core/renderer/errors.js';
import { createJobWorkers } from '../src/application/job-workers/registry.js';

test('worker registry composes analyze and render adapters with their failure contracts', async () => {
  const asset = { assetId: 'ast_video', kind: 'video', storageName: 'ast_video.mp4', streams: [] };
  const job = { jobId: 'job_render', projectId: 'prj_test', input: { revision: 0, trackId: 'trk_video' } };
  const project = { projectId: 'prj_test', revision: 0, assets: [asset], timeline: { tracks: [] } };
  const rendererCalls = [];
  const analysisProjects = { get: () => project, getJob: () => ({ status: 'running' }), async completeAnalysisJob() {} };
  const renderProjects = { get: () => project, getJob: () => ({ status: 'running' }), async transitionJob() {} };
  const workers = createJobWorkers({
    analyzer: { async analyze(input) { assert.equal(input.asset.assetId, asset.assetId); return 'analysis-result'; } },
    renderer: {
      async render(input) { assert.equal(input.jobId, job.jobId); return 'render-result'; },
      cancel(jobId) { rendererCalls.push(jobId); },
    },
  });
  assert.deepEqual(Object.keys(workers), ['analyze', 'render']);
  await workers.analyze.run({ job: { ...job, kind: 'analyze', input: { assetId: asset.assetId, baseRevision: 0 } }, projects: analysisProjects, signal: new AbortController().signal, logger: null });
  await workers.render.run({ job, projects: renderProjects, signal: new AbortController().signal, logger: null });
  workers.render.cancel('job_render');
  assert.deepEqual(rendererCalls, ['job_render']);
  assert.equal(workers.analyze.failure(new AnalysisError('BAD_MEDIA', 'bad')).code, 'BAD_MEDIA');
  assert.equal(workers.analyze.failure(new AnalysisError('BAD_MEDIA', 'bad')).message, 'bad');
  assert.equal(workers.render.failure(new RenderError('BAD_PLAN', 'bad')).code, 'BAD_PLAN');
  assert.equal(workers.render.failure(new RenderError('BAD_PLAN', 'bad')).message, 'bad');
  assert.deepEqual(workers.analyze.failure(new Error('private')), { code: 'JOB_FAILED', message: '任务执行失败。' });
});
