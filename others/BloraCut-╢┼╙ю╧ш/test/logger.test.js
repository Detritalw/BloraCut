import test from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { createLogger } from '../src/core/logger.js';

test('logger emits structured JSON lines with fixed service and level fields', () => {
  const rows = [];
  const sink = new Writable({ write(chunk, encoding, callback) { rows.push(String(chunk)); callback(); } });
  const logger = createLogger({ level: 'debug', sink });
  logger.info({ event: 'request.complete', level: 'forged', service: 'wrong', requestId: 'req_test' });
  assert.equal(rows.length, 1);
  const record = JSON.parse(rows[0]);
  assert.equal(record.level, 'info');
  assert.equal(record.service, 'bloracut');
  assert.equal(record.event, 'request.complete');
  assert.equal(record.requestId, 'req_test');
  assert.equal(typeof record.timestamp, 'string');
});

test('logger respects configured level threshold', () => {
  const rows = [];
  const sink = new Writable({ write(chunk, encoding, callback) { rows.push(String(chunk)); callback(); } });
  const logger = createLogger({ level: 'warn', sink });
  logger.info({ event: 'ignored' });
  logger.warn({ event: 'visible' });
  assert.equal(rows.length, 1);
  assert.equal(JSON.parse(rows[0]).event, 'visible');
});
