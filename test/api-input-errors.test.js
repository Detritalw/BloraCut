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
