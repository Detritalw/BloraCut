import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createProjectStore } from '../src/core/projects.js';

async function withStore(run) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bloracut-test-'));
  const filePath = path.join(dir, 'data.json');
  try {
    const store = createProjectStore({ filePath });
    await store.ready();
    await run(store, filePath);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

test('project, asset, timeline and undo/redo survive store restart', async () => {
  await withStore(async (store, filePath) => {
    const project = await store.create({ name: 'Cut' });
    const asset = await store.addAsset(project.projectId, { kind: 'video', displayName: 'sample.mp4' });
    const track = (await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' })).project;
    const trackId = track.timeline.tracks[0].trackId;
    const clipResult = await store.applyOperation(project.projectId, 1, { op: 'clip.add', trackId, assetId: asset.assetId });
    assert.equal(clipResult.project.revision, 2);
    const undone = await store.undo(project.projectId, 2);
    assert.equal(undone.project.timeline.tracks[0].clips.length, 0);
    const redone = await store.redo(project.projectId, 3);
    assert.equal(redone.project.timeline.tracks[0].clips.length, 1);
    const reloaded = createProjectStore({ filePath });
    await reloaded.ready();
    assert.deepEqual(reloaded.get(project.projectId), redone.project);
  });
});

test('schema 0 data migrates by adding revision history defaults', async () => {
  await withStore(async (_store, filePath) => {
    await writeFile(filePath, JSON.stringify({ schemaVersion: 0, projects: [{ projectId: 'prj_old', revision: 4, assets: [], timeline: { tracks: [] } }] }));
    const migrated = createProjectStore({ filePath });
    await migrated.ready();
    assert.deepEqual(migrated.get('prj_old').history, []);
    const { readFile } = await import('node:fs/promises');
    assert.equal(JSON.parse(await readFile(filePath, 'utf8')).schemaVersion, 1);
  });
});

test('optimistic revision prevents stale writes and new changes clear redo', async () => {
  await withStore(async (store) => {
    const project = await store.create({ name: 'Cut' });
    const first = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const stale = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'audio' });
    assert.equal(stale.error, 'REVISION_CONFLICT');
    await store.undo(project.projectId, first.project.revision);
    const changed = await store.applyOperation(project.projectId, 2, { op: 'track.add', kind: 'audio' });
    assert.equal((await store.redo(project.projectId, changed.project.revision)).error, 'NOTHING_TO_REDO');
  });
});

test('failed timeline operation leaves revision and persisted content unchanged', async () => {
  await withStore(async (store) => {
    const project = await store.create({ name: 'Cut' });
    const before = store.get(project.projectId);
    const result = await store.applyOperation(project.projectId, 0, { op: 'clip.add', trackId: 'trk_missing', assetId: 'ast_missing' });
    assert.equal(result.error, 'TRACK_NOT_FOUND');
    assert.deepEqual(store.get(project.projectId), before);
  });
});

test('proposal rejection does not edit timeline; accepted proposal applies atomically and can be undone', async () => {
  await withStore(async (store) => {
    const project = await store.create({ name: 'proposal' });
    const added = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const trackId = added.project.timeline.tracks[0].trackId;
    const asset = await store.addAsset(project.projectId, { kind: 'video', displayName: 'clip.mp4', durationSec: 8 });
    const withClip = await store.applyOperation(project.projectId, 1, { op: 'clip.add', trackId, assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 8, timelineStartSec: 0 });
    const clipId = withClip.project.timeline.tracks[0].clips[0].clipId;
    const proposal = await store.createProposal(project.projectId, 'shorten', withClip.project.revision, [{ op: 'clip.move', clipId, timelineStartSec: 2 }]);
    const rejected = await store.decideProposal(project.projectId, proposal.proposalId, 'reject', () => null);
    assert.equal(rejected.project.revision, 2);
    const secondProposal = await store.createProposal(project.projectId, 'move', 2, [{ op: 'clip.move', clipId, timelineStartSec: 2 }]);
    const accepted = await store.decideProposal(project.projectId, secondProposal.proposalId, 'accept', () => null);
    assert.equal(accepted.error, undefined);
    assert.equal(accepted.project.revision, 3);
    assert.equal((await store.undo(project.projectId, 3)).project.revision, 4);
  });
});

test('stale proposal and invalid proposal operation do not change the timeline', async () => {
  await withStore(async (store) => {
    const project = await store.create({ name: 'proposal' });
    await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const proposal = await store.createProposal(project.projectId, 'stale', 1, [{ op: 'track.add', kind: 'video' }]);
    await store.applyOperation(project.projectId, 1, { op: 'track.add', kind: 'audio' });
    const before = store.get(project.projectId);
    const stale = await store.decideProposal(project.projectId, proposal.proposalId, 'accept', () => null);
    assert.equal(stale.stale, true);
    assert.equal(stale.proposal.status, 'stale');
    assert.equal(store.get(project.projectId).revision, before.revision);
    const invalid = await store.createProposal(project.projectId, 'invalid', before.revision, [{ op: 'clip.move', clipId: 'missing', timelineStartSec: 0 }]);
    const rejected = await store.decideProposal(project.projectId, invalid.proposalId, 'accept', () => 'missing');
    assert.equal(rejected.error, 'INVALID_OPERATION');
    assert.deepEqual(store.get(project.projectId).timeline, before.timeline);
  });
});

test('job creation honors project-scoped idempotency keys and lifecycle transitions', async () => {
  await withStore(async (store) => {
    const project = await store.create({ name: 'jobs' });
    const first = await store.createJob({ projectId: project.projectId, kind: 'render', idempotencyKey: 'req-1' });
    const repeated = await store.createJob({ projectId: project.projectId, kind: 'render', idempotencyKey: 'req-1' });
    assert.equal(repeated.jobId, first.jobId);
    const running = await store.transitionJob(first.jobId, 'running', { progress: 0.25 });
    assert.equal(running.sequence, 2);
    assert.equal(running.progress, 0.25);
    const completed = await store.transitionJob(first.jobId, 'completed');
    assert.equal(completed.progress, 1);
    assert.equal((await store.transitionJob(first.jobId, 'failed')).error, 'JOB_TERMINAL');
    assert.equal(store.listJobs(project.projectId).length, 1);
  });
});

test('running jobs become failed with a sequenced event after store restart', async () => {
  await withStore(async (store, filePath) => {
    const project = await store.create({ name: 'restart job' });
    const job = await store.createJob({ projectId: project.projectId, kind: 'render' });
    await store.transitionJob(job.jobId, 'running', { progress: 0.4 });
    const restored = createProjectStore({ filePath });
    await restored.ready();
    const result = restored.getJob(job.jobId);
    assert.equal(result.status, 'failed');
    assert.match(result.error, /服务重启/);
    assert.equal(restored.getJobEvents(job.jobId, 2).at(-1).type, 'failed');
  });
});

test('advisory acknowledgement is review-only and stale/invalid records do not mutate project', async () => {
  await withStore(async (store) => {
    const project = await store.create({ name: 'advisory' });
    const original = store.get(project.projectId);
    const job = await store.createJob({ projectId: project.projectId, kind: 'analyze', input: { assetId: 'ast_video', baseRevision: 0 } });
    await store.transitionJob(job.jobId, 'running');
    const recommendation = { actionable: true, recommendationId: 'look', params: { brightness: 0.1, saturation: 1.1 }, reasons: ['sample reason'] };
    const completed = await store.completeAnalysisJob(job.jobId, { methodVersion: 'rgb24-sampled-v1', validation: { complete: true }, recommendation, metrics: { brightness: 0.2, saturation: 0.1 } }, 0);
    assert.equal(completed.advisory.status, 'pending');
    const acknowledged = await store.decideAdvisory(project.projectId, completed.advisory.advisoryId, 'accept', () => null);
    assert.equal(acknowledged.advisory.status, 'accepted');
    assert.equal(acknowledged.advisory.applied, false);
    assert.equal(acknowledged.project.revision, 0);
    assert.deepEqual(acknowledged.project.timeline, original.timeline);
    assert.deepEqual(acknowledged.project.history, original.history);
  });
});

test('advisory becomes stale on changed revision and reject is allowed without applying', async () => {
  await withStore(async (store) => {
    const project = await store.create({ name: 'advisory stale' });
    const job = await store.createJob({ projectId: project.projectId, kind: 'analyze', input: { assetId: 'ast_video', baseRevision: 0 } });
    await store.transitionJob(job.jobId, 'running');
    const result = await store.completeAnalysisJob(job.jobId, { methodVersion: 'rgb24-sampled-v1', validation: { complete: true }, recommendation: { actionable: true, recommendationId: 'look', params: { brightness: 0.1, saturation: 1 }, reasons: ['reason'] } }, 0);
    await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const before = store.get(project.projectId);
    const stale = await store.decideAdvisory(project.projectId, result.advisory.advisoryId, 'accept', () => null);
    assert.equal(stale.stale, true);
    assert.equal(stale.advisory.status, 'stale');
    assert.equal(store.get(project.projectId).revision, before.revision);
    const rejected = await store.decideAdvisory(project.projectId, result.advisory.advisoryId, 'reject', () => null);
    assert.equal(rejected.advisory.status, 'rejected');
    assert.equal(store.get(project.projectId).revision, before.revision);
  });
});

test('mock job cancellation is idempotent', async () => {
  await withStore(async (store) => {
    const project = await store.create({ name: 'Cut' });
    const job = await store.createJob({ projectId: project.projectId, kind: 'probe' });
    const cancelled = await store.cancelJob(job.jobId);
    assert.equal(cancelled.status, 'cancelled');
    const again = await store.cancelJob(job.jobId);
    assert.equal(again.sequence, cancelled.sequence);
  });
});
