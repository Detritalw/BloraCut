import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createProjectStore } from '../src/core/projects.js';
import { createProjectFilePersistence } from '../src/core/projects/file-persistence.js';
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
  assert.throws(() => migrateProjectStore({ schemaVersion: '1', projects: [], jobs: [] }), /schema 无效/);
  assert.throws(() => migrateProjectStore({ projects: [], jobs: [] }), /schema 无效/);
  assert.throws(() => migrateProjectStore({ schemaVersion: 1, projects: [] }), /schema 无效/);
  for (const invalid of [
    { schemaVersion: 1, projects: [null], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_missing_assets', timeline: { tracks: [] } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_bad', assets: [], timeline: { tracks: null } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_bad_track', assets: [], timeline: { tracks: [null] } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: '', assets: [], timeline: { tracks: [] } }], jobs: [] },
    { schemaVersion: 1, projects: [], jobs: [null] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] } }], jobs: [{ jobId: 'job_a', projectId: 'prj_a', kind: 'render', status: 'running', sequence: 1, events: {} }] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] } }], jobs: [{ jobId: 'job_a', projectId: 'prj_a', kind: 'render', status: 'running', sequence: Infinity }] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] } }], jobs: [{ jobId: 'job_a', projectId: 'prj_a', kind: 'render', status: 'running', sequence: Number.MAX_SAFE_INTEGER }] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] } }], jobs: [{ jobId: 'job_a', projectId: 'prj_a', kind: 'render', status: 'running', progress: 1.5 }] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] } }], jobs: [{ jobId: 'job_a', projectId: 'prj_a', kind: 'render', status: 'running', error: {} }] },
    ...[
      { status: 'queued', finishedAt: 'not-a-date' },
      { status: 'running', finishedAt: '2026-01-01T00:00:00.000Z' },
      { status: 'running', result: {} },
      { status: 'completed', progress: 0.5 },
      { status: 'completed', error: 'unexpected' },
      { status: 'failed', error: 'failed', result: {} },
      { status: 'cancelled', error: 'unexpected' },
    ].map((job) => ({ schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] } }], jobs: [{ jobId: 'job_bad_state', projectId: 'prj_a', kind: 'render', ...job }] })),
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] } }], jobs: [{ jobId: 'job_a', projectId: 'prj_a', kind: 'render', status: 'running', sequence: 3, events: [{ sequence: 1, type: 'snapshot', createdAt: '2026-01-01T00:00:00.000Z' }, { sequence: 3, type: 'running', createdAt: '2026-01-01T00:00:01.000Z' }] }] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] } }], jobs: [{ jobId: 'job_a', projectId: 'prj_a', kind: 'render', status: 'running', sequence: 1, events: [{ sequence: 1, type: 'snapshot' }] }] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] } }], jobs: [{ jobId: 'job_a', projectId: 'prj_a', kind: 'render', status: 'running', sequence: Number.MAX_SAFE_INTEGER - 1, events: [{ sequence: Number.MAX_SAFE_INTEGER - 1, type: 'running', createdAt: '2026-01-01T00:00:00.000Z' }] }] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', revision: Number.MAX_SAFE_INTEGER, assets: [], timeline: { tracks: [] } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [{ assetId: 'ast_video', kind: 'video' }], timeline: { tracks: [{ trackId: 'trk_audio', kind: 'audio', clips: [{ clipId: 'clip_one', assetId: 'ast_video', sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0 }] }] } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [{ assetId: 'ast_video', kind: 'video', status: 'registered', durationSec: 5 }], timeline: { tracks: [{ trackId: 'trk_video', kind: 'video', clips: [{ clipId: 'clip_one', assetId: 'ast_video', sourceInSec: 5, sourceOutSec: null, timelineStartSec: 0 }] }] } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [{ assetId: 'ast_video', kind: 'video' }], timeline: { tracks: [{ trackId: 'trk_video', kind: 'video', clips: [{ clipId: 'clip_one', assetId: 'ast_video', sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0 }] }, { trackId: 'trk_video', kind: 'video', clips: [] }] } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [{ assetId: 'ast_video', kind: 'video', status: 'deleted' }], timeline: { tracks: [] } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [{ assetId: 'ast_video', status: 'registered' }], timeline: { tracks: [] } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [{ assetId: 'ast_video', kind: 'video', status: 'ready', storageName: 'ast_other.mp4' }], timeline: { tracks: [] } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [{ assetId: 'ast_video', kind: 'video', status: 'ready', storageName: '../ast_video.mp4' }], timeline: { tracks: [] } }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, history: [{ tracks: [{ trackId: 'trk_bad', kind: 'other', clips: [] }] }] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, redoStack: [{}] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, auditLog: [null] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, auditLog: [{ sequence: 2, type: 'timeline.operation', at: '2026-01-01T00:00:00.000Z' }] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, auditLog: [{ sequence: 1, type: 'timeline.operation', at: '2026-01-01T00:00:00.000Z' }, { sequence: 1, type: 'timeline.operation', at: '2026-01-01T00:00:01.000Z' }] }], jobs: [] },
    ...['history', 'redoStack', 'proposals', 'advisories', 'auditLog'].map((field) => ({ schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, [field]: {} }], jobs: [] })),
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, proposals: [null] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, proposals: [{ proposalId: 'prop_a', projectId: 'prj_other', baseRevision: 0, summary: 'x', source: 'test', operations: [{}], status: 'pending', createdAt: '2026-01-01T00:00:00.000Z' }] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, proposals: [{ proposalId: 'prop_a', projectId: 'prj_a', baseRevision: 0, summary: 'x', source: 'test', operations: [{}], status: 'pending', decidedAt: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' }] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, proposals: [{ proposalId: 'prop_a', projectId: 'prj_a', baseRevision: 0, summary: 'x', source: 'test', operations: [{}], status: 'accepted', createdAt: '2026-01-01T00:00:00.000Z' }] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, proposals: [
      { proposalId: 'prop_same', projectId: 'prj_a', baseRevision: 0, summary: 'x', source: 'test', operations: [{}], status: 'pending', createdAt: '2026-01-01T00:00:00.000Z' },
      { proposalId: 'prop_same', projectId: 'prj_a', baseRevision: 0, summary: 'y', source: 'test', operations: [{}], status: 'pending', createdAt: '2026-01-01T00:00:00.000Z' },
    ] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, advisories: [null] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, advisories: [{ advisoryId: 'adv_a', projectId: 'prj_a', kind: 'color', sourceJobId: 'job_a', baseRevision: 0, recommendation: {}, status: 'unknown', createdAt: '2026-01-01T00:00:00.000Z' }] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, advisories: [{ advisoryId: 'adv_a', projectId: 'prj_a', kind: 'color', sourceJobId: 'job_a', assetId: 'ast_a', baseRevision: 0, methodVersion: 'v1', recommendation: {}, status: 'pending', decidedAt: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' }] }], jobs: [] },
    { schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, advisories: [{ advisoryId: 'adv_a', projectId: 'prj_a', kind: 'color', sourceJobId: 'job_missing', assetId: 'ast_a', baseRevision: 0, methodVersion: 'v1', recommendation: {}, status: 'pending', createdAt: '2026-01-01T00:00:00.000Z' }] }], jobs: [] },
    ...['render', 'queued', 'prj_b'].map((mismatch) => ({
      schemaVersion: 1,
      projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, advisories: [{ advisoryId: 'adv_a', projectId: 'prj_a', kind: 'color-recommendation', sourceJobId: 'job_a', assetId: 'ast_a', baseRevision: 0, methodVersion: 'v1', recommendation: {}, status: 'pending', createdAt: '2026-01-01T00:00:00.000Z' }] }, ...(mismatch === 'prj_b' ? [{ projectId: 'prj_b', assets: [], timeline: { tracks: [] } }] : [])],
      jobs: [{ jobId: 'job_a', projectId: mismatch === 'prj_b' ? 'prj_b' : 'prj_a', kind: mismatch === 'render' ? 'render' : 'analyze', status: mismatch === 'queued' ? 'queued' : 'completed', input: { assetId: 'ast_a' } }],
    })),
    { schemaVersion: 0, projects: [null] },
  ]) assert.throws(() => migrateProjectStore(invalid), /schema 无效/);
  const duplicateAssets = { schemaVersion: 1, projects: [
    { projectId: 'prj_a', assets: [{ assetId: 'ast_same' }], timeline: { tracks: [] } },
    { projectId: 'prj_b', assets: [{ assetId: 'ast_same' }], timeline: { tracks: [] } },
  ], jobs: [] };
  assert.throws(() => migrateProjectStore(duplicateAssets), /assetId/);
  assert.throws(() => migrateProjectStore({ schemaVersion: 1, projects: [{ projectId: 'prj_bad_asset', assets: [{ assetId: '' }], timeline: { tracks: [] } }], jobs: [] }), /无效或重复 assetId/);
  assert.throws(() => migrateProjectStore({ schemaVersion: 1, projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] } }], jobs: [{ jobId: 'job_a', projectId: 'prj_missing', kind: 'render', status: 'queued' }] }), /无效 projectId 引用/);
  const historicalDeletedAsset = { schemaVersion: 1, projects: [{
    projectId: 'prj_a', assets: [], timeline: { tracks: [] },
    history: [{ tracks: [{ trackId: 'trk_old', kind: 'video', clips: [{ clipId: 'clip_old', assetId: 'ast_deleted', sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0 }] }] }],
  }], jobs: [] };
  assert.equal(migrateProjectStore(historicalDeletedAsset).migrated, false);
  const linkedAdvisory = {
    schemaVersion: 1,
    projects: [{ projectId: 'prj_a', assets: [], timeline: { tracks: [] }, advisories: [{ advisoryId: 'adv_a', projectId: 'prj_a', kind: 'color-recommendation', sourceJobId: 'job_a', assetId: 'ast_a', baseRevision: 0, methodVersion: 'v1', recommendation: {}, status: 'pending', createdAt: '2026-01-01T00:00:00.000Z' }] }],
    jobs: [{ jobId: 'job_a', projectId: 'prj_a', kind: 'analyze', status: 'completed', input: { assetId: 'ast_a' } }],
  };
  assert.equal(migrateProjectStore(linkedAdvisory).migrated, false);
  Object.assign(linkedAdvisory.projects[0].advisories[0], {
    status: 'stale', staleReason: 'PROJECT_REVISION_CHANGED_DURING_ANALYSIS',
  });
  assert.equal(migrateProjectStore(linkedAdvisory).migrated, false);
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

test('restart recovery rejects exhausted event sequences without partially changing jobs', () => {
  const state = { jobs: [
    { jobId: 'job_recoverable', status: 'running', sequence: 2, events: [] },
    { jobId: 'job_exhausted', status: 'running', sequence: Number.MAX_SAFE_INTEGER - 1, events: [] },
  ] };
  const before = structuredClone(state);

  assert.throws(() => recoverInterruptedJobs(state), /事件序号耗尽/);
  assert.deepEqual(state, before);
});

test('failed atomic save removes its temporary file', async () => {
  await withProjectStore(async (_store, filePath) => {
    await mkdir(filePath);
    const persistence = createProjectFilePersistence(filePath);
    await assert.rejects(persistence.save({ schemaVersion: 1, projects: [], jobs: [] }));
    assert.deepEqual(await readdir(path.dirname(filePath)), [path.basename(filePath)]);
  });
});

test('file persistence refuses invalid serialized schema before creating a file', async () => {
  await withProjectStore(async (_store, filePath) => {
    const persistence = createProjectFilePersistence(filePath);
    const invalidState = {
      schemaVersion: 1,
      projects: [{ projectId: 'prj_bad', assets: [], timeline: { tracks: [{ trackId: 'trk_bad', kind: 'invalid', clips: [] }] } }],
      jobs: [],
    };
    await assert.rejects(persistence.save(invalidState), /schema 无效/);
    await assert.rejects(readFile(filePath), { code: 'ENOENT' });
    assert.deepEqual(await readdir(path.dirname(filePath)), []);
  });
});

test('file persistence does not write legacy schema without applying migration', async () => {
  await withProjectStore(async (_store, filePath) => {
    const persistence = createProjectFilePersistence(filePath);
    await assert.rejects(persistence.save({ schemaVersion: 0, projects: [{ projectId: 'prj_old', timeline: { tracks: [] } }] }), /当前 schemaVersion/);
    await assert.rejects(readFile(filePath), { code: 'ENOENT' });
    assert.deepEqual(await readdir(path.dirname(filePath)), []);
  });
});
