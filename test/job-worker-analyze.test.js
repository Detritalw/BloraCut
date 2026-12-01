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
