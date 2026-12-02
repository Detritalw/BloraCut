import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApiRouter } from '../src/api/router.js';
import { API_ROUTE_ORDER } from '../src/api/route-order.js';

test('API router owns explicit ordered dispatch and does not create a server', async () => {
  const source = await readFile(new URL('../src/api/router.js', import.meta.url), 'utf8');
  assert.match(source, /export function createApiRouter/);
  assert.doesNotMatch(source, /createServer\s*\(/);
  assert.deepEqual(API_ROUTE_ORDER, ['prototype', 'health', 'job', 'renderResult', 'media', 'asset', 'advisory', 'proposal', 'project', 'timeline', 'webAsset']);
  assert.deepEqual(API_ROUTE_ORDER.filter((name) => name !== 'health').sort(), ['advisory', 'asset', 'job', 'media', 'project', 'proposal', 'prototype', 'renderResult', 'timeline', 'webAsset'].sort());
  assert.match(source, /for\s*\(const routeName of API_ROUTE_ORDER\)/);
  assert.match(source, /url\.pathname === '\/api\/health'/);
  assert.match(source, /registerJobRoutes/);
});

test('API router delegates readiness and maps its status and body without probing local executables', async () => {
  const expected = { statusCode: 503, body: { status: 'degraded', checks: { store: true, ffmpeg: false, ffprobe: true } } };
  let checks = 0;
  const route = createApiRouter({
    projects: {}, media: {}, renderer: {}, jobRunner: {}, jobWorkflow: {},
    checkDependencies: async () => { checks += 1; return expected; },
  });
  const response = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } };
  await route({ method: 'GET' }, response, new URL('http://localhost/api/health'));
  assert.equal(checks, 1);
  assert.equal(response.status, 503);
  assert.deepEqual(JSON.parse(response.body), expected.body);
});
