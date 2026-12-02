import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/api/app.js';
import { createRenderer } from '../src/core/renderer.js';
import { ffmpegSkip } from './helpers/ffmpeg.js';
import { createRenderProject, withRenderWorkspace } from './helpers/renderer.js';

test('render Job binds revision and exposes completed artifact via download route', { skip: ffmpegSkip }, async () => {
  await withRenderWorkspace(async ({ root, mediaRoot, renderRoot }) => {
    const { store: projects, project, trackId, media } = await createRenderProject({ root, mediaRoot, name: 'api render' });
    const app = createApp({ projects, media, renderer: createRenderer({ mediaRoot, outputRoot: renderRoot, timeoutMs: 30_000 }) });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${app.address().port}`;
    try {
      const response = await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectId: project.projectId, revision: project.revision, trackId, kind: 'render' }) });
      assert.equal(response.status, 202);
      const { job } = await response.json();
      let resultJob;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        resultJob = projects.getJob(job.jobId);
        if (['completed', 'failed'].includes(resultJob.status)) break;
      }
      assert.equal(resultJob.status, 'completed', resultJob.error ?? 'render did not finish');
      const events = await fetch(`${base}/api/jobs/${job.jobId}/events`, { headers: { 'last-event-id': '1' } });
      assert.match(await events.text(), /event: completed/);
      const download = await fetch(`${base}/api/jobs/${job.jobId}/result`);
      assert.equal(download.status, 200);
      assert.match(download.headers.get('content-type'), /video\/mp4/);
      assert.ok((await download.arrayBuffer()).byteLength > 1000);
    } finally {
      await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
    }
  });
});
