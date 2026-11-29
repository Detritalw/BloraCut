import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectState, createPreferences } from '../src/web/lib/project-state.js';

test('project state is a single owner with load notification and require guard', () => {
  const loaded = [];
  const errors = [];
  const state = createProjectState({ onLoaded: (project) => loaded.push(project), onError: (error) => errors.push(error) });
  assert.equal(state.getProject(), null);
  assert.equal(state.requireProject(), null);
  assert.equal(errors.length, 1);
  const project = { projectId: 'prj_a', revision: 1 };
  state.setProject(project);
  assert.equal(state.getProject(), project);
  assert.deepEqual(loaded, [project]);
  assert.equal(state.requireProject(), project);
  assert.equal(errors.length, 1);
});

test('preferences fall back safely when storage throws or is missing', () => {
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const prefs = createPreferences(throwing);
  assert.equal(prefs.getPreference('k', 'fallback'), 'fallback');
  prefs.setPreference('k', 'v'); // must not throw
  const memory = new Map();
  const working = createPreferences({ getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) });
  working.setPreference('width', 250);
  assert.equal(working.getPreference('width', '0'), '250');
});
