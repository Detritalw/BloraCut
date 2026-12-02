import test from 'node:test';
import assert from 'node:assert/strict';
import { registerTimelineRoutes } from '../src/api/routes/timeline.js';

function responseRecorder() {
  return {
    status: null,
    body: null,
    writeHead(status) { this.status = status; },
    end(body) { this.body = body === undefined ? undefined : JSON.parse(body); },
  };
}

test('timeline route preserves read and undo dispatch behavior', async () => {
  const project = { projectId: 'prj_route', revision: 2, timeline: { tracks: [] } };
  const calls = [];
  const projects = {
    get(id) { assert.equal(id, project.projectId); return project; },
    undo: async (...args) => { calls.push(['undo', ...args]); return { project }; },
  };
  const route = registerTimelineRoutes({
    projects,
    readJson: async () => ({ baseRevision: 2 }),
    sendJson(response, status, body) { response.writeHead(status); response.end(JSON.stringify(body)); return true; },
    sendError(response, status, code, message, details) { response.writeHead(status); response.end(JSON.stringify({ error: { code, message, details } })); return true; },
  });

  const readResponse = responseRecorder();
  assert.equal(await route({ method: 'GET' }, readResponse, new URL('http://localhost/api/projects/prj_route/timeline')), true);
  assert.equal(readResponse.status, 200);
  assert.deepEqual(readResponse.body, { revision: 2, timeline: project.timeline });

  const undoResponse = responseRecorder();
  assert.equal(await route({ method: 'POST' }, undoResponse, new URL('http://localhost/api/projects/prj_route/undo')), true);
  assert.equal(undoResponse.status, 200);
  assert.deepEqual(calls, [['undo', 'prj_route', 2]]);
});

test('timeline route rejects invalid operations before store mutation', async () => {
  let mutated = false;
  const route = registerTimelineRoutes({
    projects: { applyOperation: async () => { mutated = true; } },
    readJson: async () => ({ baseRevision: 0, operation: { op: 'unsupported' } }),
    sendJson(response, status, body) { response.writeHead(status); response.end(JSON.stringify(body)); return true; },
    sendError(response, status, code, message) { response.writeHead(status); response.end(JSON.stringify({ error: { code, message } })); return true; },
  });
  const response = responseRecorder();
  await route({ method: 'POST' }, response, new URL('http://localhost/api/projects/prj_route/operations'));
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'INVALID_OPERATION');
  assert.equal(mutated, false);
});
