import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnalysisAdvisory } from '../src/core/projects/advisories.js';
import { withProjectStore } from './helpers/project-store.js';

test('advisory acknowledgement is review-only and stale/invalid records do not mutate project', async () => {
  await withProjectStore(async (store) => {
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

test('advisory acceptance requires a validator and leaves state unchanged without one', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'advisory validator' });
    const job = await store.createJob({ projectId: project.projectId, kind: 'analyze', input: { assetId: 'ast_video', baseRevision: 0 } });
    await store.transitionJob(job.jobId, 'running');
    const result = await store.completeAnalysisJob(job.jobId, {
      methodVersion: 'rgb24-sampled-v1',
      validation: { complete: true },
      recommendation: { actionable: true, recommendationId: 'look', params: { brightness: 0.1, saturation: 1 }, reasons: ['reason'] },
    }, 0);
    const before = store.get(project.projectId);

    assert.deepEqual(await store.decideAdvisory(project.projectId, result.advisory.advisoryId, 'accept'), { error: 'INVALID_ADVISORY' });
    assert.deepEqual(await store.decideAdvisory(project.projectId, result.advisory.advisoryId, 'accept', () => { throw new Error('validator failure'); }), { error: 'INVALID_ADVISORY' });
    assert.deepEqual(store.get(project.projectId), before);
  });
});

test('advisory domain refuses structurally invalid recommendations despite permissive validators', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'advisory structure' });
    const job = await store.createJob({ projectId: project.projectId, kind: 'analyze', input: { assetId: 'ast_video', baseRevision: 0 } });
    await store.transitionJob(job.jobId, 'running');
    const result = await store.completeAnalysisJob(job.jobId, {
      methodVersion: 'rgb24-sampled-v1',
      validation: { complete: true },
      recommendation: { actionable: true, recommendationId: 'look', params: { brightness: Number.NaN }, reasons: ['reason'] },
    }, 0);
    const before = store.get(project.projectId);

    assert.deepEqual(await store.decideAdvisory(project.projectId, result.advisory.advisoryId, 'accept', () => null), { error: 'INVALID_ADVISORY' });
    assert.deepEqual(store.get(project.projectId), before);
  });
});

test('advisory becomes stale on changed revision and reject is allowed without applying', async () => {
  await withProjectStore(async (store) => {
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
    assert.equal(store.get(project.projectId).auditLog.at(-1).type, 'advisory.stale');
    assert.equal(store.get(project.projectId).auditLog.at(-1).revision, before.revision);
    const rejected = await store.decideAdvisory(project.projectId, result.advisory.advisoryId, 'reject', () => null);
    assert.equal(rejected.advisory.status, 'rejected');
    assert.equal(store.get(project.projectId).revision, before.revision);
  });
});

test('analysis advisory creation belongs to review domain and marks stale base revisions', () => {
  const project = { projectId: 'prj_review', revision: 8, advisories: [] };
  const job = { jobId: 'job_analysis', input: { assetId: 'ast_video' } };
  const result = { validation: { complete: true }, recommendation: { actionable: true, values: { brightness: 1.1 } }, methodVersion: 'test' };
  assert.equal(createAnalysisAdvisory(project, job, { validation: { complete: false }, recommendation: { actionable: true } }, 7), null);
  const advisory = createAnalysisAdvisory(project, job, result, 7);
  assert.equal(advisory.status, 'stale');
  assert.equal(advisory.staleReason, 'PROJECT_REVISION_CHANGED_DURING_ANALYSIS');
  assert.equal(advisory.sourceJobId, job.jobId);
  assert.deepEqual(project.advisories, [advisory]);
  assert.equal(project.auditLog.at(-1).type, 'advisory.stale');
});

test('analysis completion rejects a revision that differs from the Job binding', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'analysis binding' });
    const job = await store.createJob({ projectId: project.projectId, kind: 'analyze', input: { assetId: 'ast_video', baseRevision: 0 } });
    await store.transitionJob(job.jobId, 'running');
    const before = store.get(project.projectId);
    const running = store.getJob(job.jobId);
    const result = { methodVersion: 'rgb24-sampled-v1', validation: { complete: true }, recommendation: { actionable: true, recommendationId: 'look', params: { brightness: 0.1, saturation: 1 }, reasons: ['reason'] } };

    assert.deepEqual(await store.completeAnalysisJob(job.jobId, result, 1), { error: 'ANALYSIS_REVISION_MISMATCH' });
    assert.deepEqual(store.get(project.projectId), before);
    assert.deepEqual(store.getJob(job.jobId), running);
  });
});

test('analysis completion rejects a project changed since the Job was queued without mutating it', async () => {
  await withProjectStore(async (store) => {
    const project = await store.create({ name: 'analysis stale project' });
    const job = await store.createJob({ projectId: project.projectId, kind: 'analyze', input: { assetId: 'ast_video', baseRevision: 0 } });
    await store.transitionJob(job.jobId, 'running');
    await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const beforeProject = store.get(project.projectId);
    const beforeJob = store.getJob(job.jobId);
    const result = { methodVersion: 'rgb24-sampled-v1', validation: { complete: true }, recommendation: { actionable: true, recommendationId: 'look', params: { brightness: 0.1, saturation: 1 }, reasons: ['reason'] } };

    assert.deepEqual(await store.completeAnalysisJob(job.jobId, result, 0), { error: 'ANALYSIS_PROJECT_CHANGED' });
    assert.deepEqual(store.get(project.projectId), beforeProject);
    assert.deepEqual(store.getJob(job.jobId), beforeJob);
  });
});
