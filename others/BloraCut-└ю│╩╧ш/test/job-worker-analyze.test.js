import test from 'node:test';
import assert from 'node:assert/strict';
import { runAnalysisJob } from '../src/application/job-workers/analyze.js';

test('analysis worker revalidates asset availability when execution starts', async () => {
  let analyzed = false;
  await assert.rejects(runAnalysisJob({
    job: { jobId: 'job_analysis', projectId: 'prj_test', input: { assetId: 'ast_removed' } },
    projects: { get: () => ({ assets: [] }) },
    analyzer: { analyze: async () => { analyzed = true; } },
  }), { code: 'ASSET_UNAVAILABLE', status: 404 });
  assert.equal(analyzed, false);
});

test('analysis worker forwards video frame rate and completes with the analyzer result', async () => {
  const project = {
    projectId: 'prj_test',
    revision: 1,
    assets: [{ assetId: 'ast_video', kind: 'video', storageName: 'ast_video.mp4', streams: [{ kind: 'video', frameRate: '30000/1001' }] }],
  };
  let analyzedAsset;
  let completedResult;
  const result = { schemaVersion: 1, methodVersion: 'rgb24-sampled-v1', validation: { complete: true }, recommendation: { actionable: true } };
  await runAnalysisJob({
    job: { jobId: 'job_analysis', projectId: project.projectId, input: { assetId: 'ast_video', baseRevision: 1 } },
    projects: {
      get: () => project,
      getJob: () => ({ status: 'running' }),
      completeAnalysisJob: async (jobId, value) => { completedResult = value; return { job: { jobId } }; },
    },
    analyzer: { analyze: async ({ asset }) => { analyzedAsset = asset; return result; } },
  });
  assert.equal(analyzedAsset.frameRate, '30000/1001');
  assert.equal(completedResult, result);
});

test('analysis worker reports a revision race as a terminal Job failure', async () => {
  const project = { projectId: 'prj_test', revision: 1, assets: [{ assetId: 'ast_video', kind: 'video', storageName: 'ast_video.mp4' }] };
  await assert.rejects(runAnalysisJob({
    job: { jobId: 'job_analysis', projectId: project.projectId, input: { assetId: 'ast_video', baseRevision: 0 } },
    projects: {
      get: () => project,
      getJob: () => ({ status: 'running' }),
      completeAnalysisJob: async () => ({ error: 'ANALYSIS_PROJECT_CHANGED' }),
    },
    analyzer: { analyze: async () => ({ validation: { complete: true } }) },
  }), { code: 'ANALYSIS_PROJECT_CHANGED', status: 409 });
});
