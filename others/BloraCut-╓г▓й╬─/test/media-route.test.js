import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { registerMediaRoutes } from '../src/api/routes/media.js';

async function withMediaRoute(run) {
  let closes = 0;
  const handle = {
    close: async () => { closes += 1; },
    createReadStream() { throw new Error('unexpected stream'); },
  };
  const route = registerMediaRoutes({
    projects: { get: () => ({ assets: [{ assetId: 'ast_one', storageName: 'ast_one.mp4', mimeType: 'video/mp4' }] }) },
    media: { openAsset: async () => ({ handle, stats: { size: 100 } }) },
    sendError(response, status, code) { response.writeHead(status); response.end(code); },
  });
  const server = createServer(async (request, response) => {
    await route(request, response, new URL(request.url, 'http://localhost'));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await run(`http://127.0.0.1:${server.address().port}`, () => closes);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('media route closes opened handles after HEAD and unsatisfiable ranges', async () => {
  await withMediaRoute(async (base, closeCount) => {
    const head = await fetch(`${base}/api/projects/prj_one/assets/ast_one/media`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-length'), '100');
    assert.equal(closeCount(), 1);
  });
  await withMediaRoute(async (base, closeCount) => {
    const response = await fetch(`${base}/api/projects/prj_one/assets/ast_one/media`, { headers: { range: 'bytes=100-' } });
    assert.equal(response.status, 416);
    assert.equal(response.headers.get('content-range'), 'bytes */100');
    assert.equal(closeCount(), 1);
  });
});
