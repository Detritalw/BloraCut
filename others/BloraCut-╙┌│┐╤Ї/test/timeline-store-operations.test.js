import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimelineOperations } from '../src/core/projects/timeline.js';

const clone = structuredClone;

test('timeline store operations check the freshest revision inside the shared mutation boundary', async () => {
  const project = { projectId: 'prj_test', revision: 4, assets: [], timeline: { tracks: [] }, history: [], redoStack: [], auditLog: [] };
  let mutations = 0;
  const operations = createTimelineOperations({ getProject: () => project, clone, mutate: async (task) => { mutations += 1; return task(); } });
  const stale = await operations.applyOperation(project.projectId, 3, { op: 'track.add', kind: 'video' });
  assert.equal(stale.error, 'REVISION_CONFLICT');
  assert.equal(mutations, 1);
  assert.equal(project.timeline.tracks.length, 0);
  const applied = await operations.applyOperation(project.projectId, 4, { op: 'track.add', kind: 'video' });
  assert.equal(applied.project.revision, 5);
  assert.equal(mutations, 2);
});
