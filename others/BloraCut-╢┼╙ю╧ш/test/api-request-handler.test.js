import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequestHandler } from '../src/api/request-handler.js';
import { decodeRouteParameter } from '../src/api/http.js';

function response() {
  const events = new EventEmitter();
  return Object.assign(events, {
    headers: {},
    headersSent: false,
    setHeader(name, value) { this.headers[name] = value; },
    writeHead(status, headers) { this.statusCode = status; this.headersSent = true; this.responseHeaders = headers; },
    end(body) { this.body = body; this.emit('finish'); },
    destroy() { this.destroyed = true; },
  });
}

test('request handler maps known errors, hides internal details and logs normalized routes', async () => {
  const logs = [];
  const handler = createRequestHandler({
    routeRequest: async () => { throw new Error('private internal detail'); },
    logger: { info: (event) => logs.push(event), log: (level, event) => logs.push({ level, ...event }) },
    createRequestId: () => 'request-test',
    now: (() => { let time = 0n; return () => (time += 1_000_000n); })(),
  });
  const result = response();
  await handler({ method: 'GET', url: '/api/projects/prj_secret?token=hidden' }, result);
  assert.equal(result.headers['x-request-id'], 'request-test');
  assert.equal(result.statusCode, 500);
  assert.deepEqual(JSON.parse(result.body), { error: { code: 'INTERNAL_ERROR', message: '服务暂时无法处理请求。' } });
  assert.equal(JSON.stringify(logs).includes('prj_secret'), false);
  assert.equal(JSON.stringify(logs).includes('token=hidden'), false);
  assert.equal(JSON.stringify(logs).includes('private internal detail'), false);
  assert.equal(logs[0].level, 'error');
});

test('request handler preserves explicit client error response and destroys sent responses', async () => {
  const logs = [];
  const handler = createRequestHandler({
    routeRequest: async (_request, responseRef) => { responseRef.headersSent = true; throw Object.assign(new Error('invalid'), { status: 400, code: 'INVALID_INPUT' }); },
    logger: { info() {}, log: (level, event) => logs.push({ level, ...event }) },
    createRequestId: () => 'request-client',
  });
  const result = response();
  await handler({ method: 'POST', url: '/api/test' }, result);
  assert.equal(result.destroyed, true);
  assert.equal(logs[0].level, 'warn');
  assert.equal(logs[0].code, 'INVALID_INPUT');
});
test('request handler returns explicit client errors as structured JSON', async () => {
  const handler = createRequestHandler({
    routeRequest: async () => { throw Object.assign(new Error('bad input'), { status: 422, code: 'INVALID_INPUT' }); },
    logger: { info() {}, log() {} },
    createRequestId: () => 'request-invalid',
  });
  const result = response();
  await handler({ method: 'POST', url: '/api/test' }, result);
  assert.equal(result.statusCode, 422);
  assert.deepEqual(JSON.parse(result.body), { error: { code: 'INVALID_INPUT', message: 'bad input' } });
});

test('route parameter decoder accepts complete identifiers and rejects malformed or segmented values', () => {
  assert.equal(decodeRouteParameter('job_abc-123'), 'job_abc-123');
  for (const value of ['', '%', '%2F', 'a%2Fb', '%00']) {
    assert.throws(() => decodeRouteParameter(value), { status: 400, code: 'INVALID_PATH_PARAMETER' });
  }
});
