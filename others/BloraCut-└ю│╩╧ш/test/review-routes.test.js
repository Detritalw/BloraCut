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

function advisory(overrides = {}) {
  return {
    advisoryId: 'adv_1',
    kind: 'color-recommendation',
    methodVersion: 'rgb24-sampled-v1',
    status: 'pending',
    baseRevision: 0,
    recommendation: {
      actionable: true,
      recommendationId: 'vivid-boost',
      reasons: ['reason'],
      structuredEffects: [{ effectId: 'eff_saturation', type: 'saturation', params: { amount: 0.2, vibrance: 0 }, keyframes: [] }],
      ...overrides,
    },
  };
}

function decisionRoute(record) {
  const { sendJson, sendError } = responders();
  return registerAdvisoryRoutes({
    projects: {
      decideAdvisory(projectId, advisoryId, decision, validate) {
        const error = validate(record);
        return error ? { error: 'INVALID_ADVISORY', details: error } : { advisory: { ...record, status: decision === 'accept' ? 'accepted' : 'rejected' }, project: { projectId, revision: 0 } };
      },
    },
    sendJson,
    sendError,
  });
}

test('advisory route accepts structured effects and rejects out-of-domain parameters', async () => {
  const valid = recorder();
  await decisionRoute(advisory())({ method: 'POST' }, valid, new URL('http://localhost/api/projects/prj_test/advisories/adv_1/accept'));
  assert.equal(valid.status, 200);
  assert.equal(valid.body.applied, false);
  assert.equal(valid.body.project.revision, 0);

  const invalid = recorder();
  const record = advisory({ structuredEffects: [{ effectId: 'eff_saturation', type: 'saturation', params: { amount: 9 }, keyframes: [] }] });
  await decisionRoute(record)({ method: 'POST' }, invalid, new URL('http://localhost/api/projects/prj_test/advisories/adv_1/accept'));
  assert.equal(invalid.status, 409);
  assert.equal(invalid.body.error.code, 'INVALID_ADVISORY');
});

test('advisory route accepts the compatibility single structuredEffect shape', async () => {
  const response = recorder();
  const record = advisory({
    structuredEffects: undefined,
    structuredEffect: { effectId: 'eff_saturation', type: 'saturation', params: { amount: 0.2, vibrance: 0 }, keyframes: [] },
  });
  await decisionRoute(record)({ method: 'POST' }, response, new URL('http://localhost/api/projects/prj_test/advisories/adv_1/accept'));
  assert.equal(response.status, 200);
});

test('advisory route keeps legacy reviewed records reviewable', async () => {
  const response = recorder();
  const record = advisory({ structuredEffects: undefined, params: { brightness: 0.1, saturation: 1 } });
  await decisionRoute(record)({ method: 'POST' }, response, new URL('http://localhost/api/projects/prj_test/advisories/adv_1/accept'));
  assert.equal(response.status, 200);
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
