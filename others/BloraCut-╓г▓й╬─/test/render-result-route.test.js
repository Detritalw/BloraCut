import test from 'node:test';
import assert from 'node:assert/strict';
import { registerRenderResultRoutes } from '../src/api/routes/render-results.js';

test('render result route delegates file access to renderer result storage', async () => {
  const response = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end() {}, once() {} };
  let filename;
  const renderer = { async openResult(value) { filename = value; return null; } };
  const route = registerRenderResultRoutes({
    projects: { getJob: () => ({ kind: 'render', status: 'completed', result: { filename: '../bad.mp4' } }) },
    renderer,
    sendError: (_response, status, code) => ({ status, code }),
  });
  const result = await route({ method: 'GET' }, response, new URL('http://localhost/api/jobs/job_render/result'));
  assert.equal(filename, '../bad.mp4');
  assert.deepEqual(result, { status: 404, code: 'RENDER_RESULT_NOT_FOUND' });
});
