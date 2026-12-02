import test from 'node:test';
import assert from 'node:assert/strict';
import { withApp, post } from './helpers/app.js';

test('project route creates, normalizes and retrieves a project', async () => {
  await withApp(async (base) => {
    const created = await post(base, '/api/projects', { name: '  Demo  ' });
    assert.equal(created.status, 201);
    const { project } = await created.json();
    assert.equal(project.name, 'Demo');
    const loaded = await fetch(`${base}/api/projects/${project.projectId}`);
    assert.equal((await loaded.json()).project.projectId, project.projectId);
  });
});

test('project route reports invalid input and unknown projects structurally', async () => {
  await withApp(async (base) => {
    const invalid = await post(base, '/api/projects', { name: '   ' });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, 'INVALID_PROJECT_NAME');
    const missing = await fetch(`${base}/api/projects/prj_missing`);
    assert.equal(missing.status, 404);
  });
});
