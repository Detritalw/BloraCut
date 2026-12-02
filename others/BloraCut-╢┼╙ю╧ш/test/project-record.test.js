import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectRecord, createProjectSchema } from '../src/core/projects/project-record.js';

test('project record helper creates the initialized schema without persistence coupling', () => {
  const state = { projects: [] };
  const project = createProjectRecord(state, '  Demo  ', '2026-01-01T00:00:00.000Z');
  assert.equal(project.name, 'Demo');
  assert.equal(project.revision, 0);
  assert.equal(state.projects[0].projectId, project.projectId);
  assert.deepEqual(project.timeline, { tracks: [] });
  assert.deepEqual(project.proposals, []);
  assert.deepEqual(project.advisories, []);
});

test('project schema initializer defines complete independent default collections', () => {
  const project = createProjectSchema({ projectId: 'prj_test', name: 'Project', now: '2026-01-01T00:00:00.000Z' });
  assert.deepEqual(Object.keys(project), ['schemaVersion', 'projectId', 'name', 'revision', 'createdAt', 'updatedAt', 'assets', 'timeline', 'history', 'redoStack', 'proposals', 'advisories', 'auditLog']);
  const second = createProjectSchema({ projectId: 'prj_second', name: 'Second', now: '2026-01-02T00:00:00.000Z' });
  project.timeline.tracks.push({ trackId: 'trk_test' });
  project.assets.push({ assetId: 'ast_test' });
  assert.deepEqual(second.timeline, { tracks: [] });
  assert.deepEqual(second.assets, []);
});

test('project creation rejects invalid names without appending a record', () => {
  const state = { projects: [] };
  for (const name of [undefined, null, 42, '', '  ', 'x'.repeat(101)]) {
    assert.deepEqual(createProjectRecord(state, name), { error: 'INVALID_PROJECT_NAME' });
    assert.deepEqual(state.projects, []);
  }
});
