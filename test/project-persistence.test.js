import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createProjectStore } from '../src/core/projects.js';
import { migrateProjectStore, recoverInterruptedJobs } from '../src/core/projects/persistence.js';
import { withProjectStore } from './helpers/project-store.js';

test('schema 0 data migrates by adding revision history defaults', async () => {
  await withProjectStore(async (_store, filePath) => {
    await writeFile(filePath, JSON.stringify({ schemaVersion: 0, projects: [{ projectId: 'prj_old', revision: 4, assets: [], timeline: { tracks: [] } }] }));
    const migrated = createProjectStore({ filePath });
    await migrated.ready();
    assert.deepEqual(migrated.get('prj_old').history, []);
    assert.equal(JSON.parse(await readFile(filePath, 'utf8')).schemaVersion, 1);
  });
});

test('legacy project state migrates optional history and review collections', () => {
  const result = migrateProjectStore({ schemaVersion: 0, projects: [{ projectId: 'prj_old', timeline: { tracks: [] } }] });
  assert.equal(result.migrated, true);
  assert.equal(result.state.schemaVersion, 1);
  assert.deepEqual(result.state.projects[0].history, []);
  assert.deepEqual(result.state.projects[0].redoStack, []);
  assert.deepEqual(result.state.projects[0].proposals, []);
  assert.deepEqual(result.state.projects[0].advisories, []);
  assert.deepEqual(result.state.projects[0].auditLog, []);
  assert.deepEqual(result.state.jobs, []);
});

test('current schema is preserved and invalid persisted shapes are rejected', () => {
  const current = { schemaVersion: 1, projects: [], jobs: [] };
  assert.deepEqual(migrateProjectStore(current), { migrated: false, state: current });
  assert.throws(() => migrateProjectStore({ schemaVersion: 2, projects: [], jobs: [] }), /schema 无效/);
  assert.throws(() => migrateProjectStore({ schemaVersion: 1, projects: [] }), /schema 无效/);
});

test('restart recovery fails only running jobs and appends a deterministic event', () => {
  const state = { jobs: [
    { jobId: 'job_running', status: 'running', sequence: 2, events: [] },
    { jobId: 'job_queued', status: 'queued', sequence: 1, events: [] },
    { jobId: 'job_done', status: 'completed', sequence: 3, events: [] },
  ] };
  assert.equal(recoverInterruptedJobs(state, '2026-01-01T00:00:00.000Z'), true);
  assert.deepEqual(state.jobs.map((job) => job.status), ['failed', 'queued', 'completed']);
  assert.deepEqual(state.jobs[0].events, [{ sequence: 3, type: 'failed', createdAt: '2026-01-01T00:00:00.000Z', error: '服务重启时任务中断；请创建新的任务。' }]);
  assert.equal(recoverInterruptedJobs(state), false);
});
