import test from 'node:test';
import assert from 'node:assert/strict';
import { runRenderJob } from '../src/application/job-workers/render.js';

test('render worker revalidates project revision when execution starts', async () => {
  let rendered = false;
  await assert.rejects(runRenderJob({
    job: { jobId: 'job_render', projectId: 'prj_test', input: { revision: 2, trackId: 'trk_test' } },
    projects: { get: () => ({ projectId: 'prj_test', revision: 3 }) },
    renderer: { render: async () => { rendered = true; } },
  }), { code: 'REVISION_CONFLICT' });
  assert.equal(rendered, false);
});

test('render worker does not transition to completed after cancellation', async () => {
  let status = 'cancelled';
  let transitionAttempts = 0;
  await runRenderJob({
    job: { jobId: 'job_render', projectId: 'prj_test', input: { revision: 3, trackId: 'trk_test' } },
    projects: {
      get: () => ({ projectId: 'prj_test', revision: 3 }),
      getJob: () => ({ status }),
      transitionJob: async (_jobId, nextStatus) => { transitionAttempts += 1; status = nextStatus; },
    },
    renderer: { render: async () => ({ filename: 'result.mp4' }) },
  });
  assert.equal(status, 'cancelled');
  assert.equal(transitionAttempts, 0);
});
