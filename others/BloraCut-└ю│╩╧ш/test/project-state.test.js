import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectState } from '../src/web/lib/project-state.js';
import { createPreferences } from '../src/web/lib/preferences.js';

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

test('queued project mutations do not migrate across a project switch', async () => {
  const state = createProjectState();
  const first = { projectId: 'prj_first', revision: 1 };
  const second = { projectId: 'prj_second', revision: 4 };
  state.setProject(first);
  let release;
  const firstMutation = state.mutateProject(() => new Promise((resolve) => { release = resolve; }));
  const secondMutation = state.mutateProject((project) => project.projectId);
  await new Promise((resolve) => setImmediate(resolve));
  state.setProject(second);
  release('first-result');
  assert.equal(await firstMutation, 'first-result');
  assert.equal(await secondMutation, null);
  assert.equal(state.getProject(), second);
});

test('project mutations remain invalid after switching away and back to the same id', async () => {
  const errors = [];
  const state = createProjectState({ onError: (error) => errors.push(error) });
  const original = { projectId: 'prj_same', revision: 1 };
  state.setProject(original);
  let release;
  const first = state.mutateProject(() => new Promise((resolve) => { release = resolve; }));
  const stale = state.mutateProject(() => 'must not run');
  await new Promise((resolve) => setImmediate(resolve));
  state.setProject({ projectId: 'prj_other', revision: 1 });
  state.setProject({ projectId: 'prj_same', revision: 8 });
  release('done');
  await first;
  assert.equal(await stale, null);
  assert.equal(errors.at(-1).message, '项目已切换，刚才的操作未应用；请重试。');
});

test('throwing error callbacks do not poison the shared mutation queue', async () => {
  const state = createProjectState({ onError() { throw new Error('view failed'); } });
  state.setProject({ projectId: 'prj_error', revision: 1 });
  const failed = state.mutateProject(() => { throw new Error('operation failed'); });
  const next = state.mutateProject((project) => project.projectId);
  assert.equal(await failed, null);
  assert.equal(await next, 'prj_error');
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
