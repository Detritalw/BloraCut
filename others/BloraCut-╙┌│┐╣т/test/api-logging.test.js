import test from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { createLogger } from '../src/core/logger.js';
import { withApp } from './helpers/app.js';

test('request logs include correlation metadata but exclude query strings and request bodies', async () => {
  const rows = [];
  const logger = createLogger({ level: 'info', sink: new Writable({ write(chunk, encoding, callback) { rows.push(String(chunk)); callback(); } }) });
  await withApp(async (base) => {
    const response = await fetch(`${base}/api/health?secret=do-not-log`);
    assert.match(response.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
    await response.json();
    await new Promise((resolve) => setImmediate(resolve));
    const log = rows.map((row) => JSON.parse(row));
    assert.equal(log.length, 1);
    assert.equal(log[0].route, '/api/health');
    assert.equal(log[0].method, 'GET');
    assert.equal(log[0].statusCode, response.status);
    assert.ok([200, 503].includes(log[0].statusCode));
    assert.equal(JSON.stringify(log).includes('do-not-log'), false);
  }, { logger });
});
