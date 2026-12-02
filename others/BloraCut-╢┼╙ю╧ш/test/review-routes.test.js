import test from 'node:test';
import assert from 'node:assert/strict';
import { registerAdvisoryRoutes } from '../src/api/routes/advisories.js';
import { registerProposalRoutes } from '../src/api/routes/proposals.js';

function recorder() {
  return { status: null, body: null, writeHead(status) { this.status = status; }, end(body) { this.body = body === undefined ? undefined : JSON.parse(body); } };
}

function responders() {
  return {
    sendJson(response, status, body) { response.writeHead(status); response.end(JSON.stringify(body)); return true; },
    sendError(response, status, code, message, details) { response.writeHead(status); response.end(JSON.stringify({ error: { code, message, ...(details ? { details } : {}) } })); return true; },
  };
}

test('advisory route lists project advisories and preserves missing-project response', async () => {
  const { sendJson, sendError } = responders();
  const route = registerAdvisoryRoutes({ projects: { listAdvisories: () => null }, sendJson, sendError });
  const response = recorder();
  await route({ method: 'GET' }, response, new URL('http://localhost/api/projects/prj_missing/advisories'));
  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'PROJECT_NOT_FOUND');
});

test('proposal route validates input before reading or mutating a project', async () => {
  const { sendJson, sendError } = responders();
  let read = false;
  const route = registerProposalRoutes({
    projects: { get() { read = true; } },
    readJson: async () => ({ prompt: ' ', baseRevision: 0 }),
    sendJson,
    sendError,
  });
  const response = recorder();
  await route({ method: 'POST' }, response, new URL('http://localhost/api/projects/prj_test/proposals'));
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'INVALID_PROPOSAL_REQUEST');
  assert.equal(read, false);
});
