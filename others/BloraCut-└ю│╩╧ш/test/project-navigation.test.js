import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectNavigation } from '../src/web/project-navigation.js';

const flushQueue = () => new Promise((resolve) => setImmediate(resolve));

function harness({ getPreference = () => null } = {}) {
  const elements = new Map();
  const select = (selector) => {
    if (!elements.has(selector)) elements.set(selector, {});
    return elements.get(selector);
  };
  const state = { loaded: [], errors: [], resetPreview: 0, resetReview: 0, rendered: 0, preferences: [] };
  const navigation = createProjectNavigation({
    api: async (url) => url === '/api/projects' ? { projects: [] } : new Promise((resolve) => state.loaded.push({ url, resolve })),
    setProject: (project) => { state.project = project; },
    getPreference,
    setPreference: (...args) => state.preferences.push(args),
    report: (error) => state.errors.push(error),
    resetPreview: () => { state.resetPreview += 1; },
    resetAnalysisUi: () => { state.resetReview += 1; },
    renderAssets: () => { state.rendered += 1; },
    renderTimeline: () => {},
    renderTracks: () => {},
    select: (selector) => {
      if (selector === '#newProject' || selector === '#projectPicker') return { addEventListener() {} };
      return select(selector);
    },
    documentRef: { querySelectorAll: () => [] },
    windowRef: { prompt: () => null },
  });
  return { navigation, state, select };
}

test('project navigation serializes switches so a slow load cannot overwrite the later choice', async () => {
  const { navigation, state } = harness();
  const first = navigation.openProject('prj_slow');
  await flushQueue();
  assert.equal(state.loaded.length, 1);
  const second = navigation.openProject('prj_new');
  state.loaded[0].resolve({ project: { projectId: 'prj_slow', name: 'Slow', revision: 1, history: [], redoStack: [] } });
  await flushQueue();
  assert.equal(state.loaded.length, 2);
  state.loaded[1].resolve({ project: { projectId: 'prj_new', name: 'New', revision: 2, history: [{}], redoStack: [] } });
  await Promise.all([first, second]);
  assert.equal(state.project.projectId, 'prj_new');
  assert.deepEqual(state.preferences, [
    ['bloracut-last-project', JSON.stringify('prj_slow')],
    ['bloracut-last-project', JSON.stringify('prj_new')],
  ]);
  assert.equal(state.resetPreview, 2);
  assert.equal(state.resetReview, 2);
});

test('project navigation initialization loads the list and reopens the saved project', async () => {
  const { navigation, state, select } = harness({ getPreference: () => JSON.stringify('prj_recent') });
  const initializing = navigation.initialize();
  await flushQueue();
  assert.ok(select('#projectList').innerHTML.includes('尚无项目'));
  assert.equal(state.loaded.length, 1);
  state.loaded[0].resolve({ project: { projectId: 'prj_recent', name: 'Recent', revision: 0, history: [], redoStack: [] } });
  await initializing;
  assert.equal(state.project.projectId, 'prj_recent');
});
