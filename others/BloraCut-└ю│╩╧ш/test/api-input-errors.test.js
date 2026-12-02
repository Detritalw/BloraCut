import test from 'node:test';
import assert from 'node:assert/strict';
import { withApp } from './helpers/app.js';

test('prototype routes preserve invalid JSON/content type and body size errors', async () => {
  await withApp(async (base) => {
    const badType = await fetch(`${base}/api/prototypes/recommendLook`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
    assert.equal(badType.status, 415);
    const badJson = await fetch(`${base}/api/prototypes/recommendLook`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
    assert.equal(badJson.status, 400);
    const oversized = await fetch(`${base}/api/prototypes/recommendLook`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: { value: 'x'.repeat(20_000) } }) });
    assert.equal(oversized.status, 413);
  });
});

test('malformed dynamic path parameters return a structured client error', async () => {
  await withApp(async (base) => {
    for (const pathname of ['/api/projects/%', '/api/projects/%2F', '/api/projects/%00']) {
      const malformed = await fetch(`${base}${pathname}`);
      assert.equal(malformed.status, 400);
      assert.deepEqual(await malformed.json(), {
        error: { code: 'INVALID_PATH_PARAMETER', message: '路径参数编码无效。' },
      });
    }
  });
});
