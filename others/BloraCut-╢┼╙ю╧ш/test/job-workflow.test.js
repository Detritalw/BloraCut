import test from 'node:test';
import assert from 'node:assert/strict';
import { createJobWorkflow, JobWorkflowError } from '../src/application/job-workflow.js';

function fakeStore({ project } = {}) {
  const jobs = [];
  return {
    jobs,
    get(projectId) { return project?.projectId === projectId ? structuredClone(project) : null; },
    async createJob(input) {
      const existing = input.idempotencyKey && jobs.find((job) => job.projectId === input.projectId && job.idempotencyKey === input.idempotencyKey);
      if (existing) return existing.kind === input.kind && JSON.stringify(existing.input ?? {}) === JSON.stringify(input.input ?? {})
        ? structuredClone(existing)
        : { error: 'IDEMPOTENCY_KEY_CONFLICT' };
      const job = { jobId: `job_${jobs.length + 1}`, projectId: input.projectId, kind: input.kind, status: 'queued', ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}), ...(input.input ? { input: structuredClone(input.input) } : {}) };
      jobs.push(job);
      return structuredClone(job);
    },
  };
}

const videoAsset = { assetId: 'ast_video', kind: 'video', storageName: 'ast_video.mp4' };
const baseProject = { projectId: 'prj_test', revision: 2, assets: [videoAsset], timeline: { tracks: [{ trackId: 'trk_v', kind: 'video', clips: [] }] } };

function setup(project = baseProject) {
  const projects = fakeStore({ project });
  const started = [];
  const workflow = createJobWorkflow({ projects, jobRunner: { start(job) { started.push(job); return true; } } });
  return { workflow, projects, started };
}

test('workflow rejects invalid kind/project and unknown projects before creating jobs', async () => {
  const { workflow, projects, started } = setup();
  await assert.rejects(workflow.submit({ body: { kind: 'nope', projectId: 'prj_test' } }), (error) => error instanceof JobWorkflowError && error.status === 400 && error.code === 'INVALID_JOB');
  await assert.rejects(workflow.submit({ body: null }), { status: 400, code: 'INVALID_JOB' });
  await assert.rejects(workflow.submit({ body: { kind: 'probe', projectId: 'prj_missing' } }), { status: 404, code: 'PROJECT_NOT_FOUND' });
  assert.equal(projects.jobs.length, 0);
  assert.equal(started.length, 0);
});

test('workflow validates idempotency key format and reuses identical submissions', async () => {
  const { workflow, projects, started } = setup();
  await assert.rejects(workflow.submit({ body: { kind: 'probe', projectId: 'prj_test' }, idempotencyKey: 'bad key!' }), { status: 400, code: 'INVALID_IDEMPOTENCY_KEY' });
  await assert.rejects(workflow.submit({ body: { kind: 'probe', projectId: 'prj_test' }, idempotencyKey: 'x'.repeat(129) }), { status: 400, code: 'INVALID_IDEMPOTENCY_KEY' });
  const first = await workflow.submit({ body: { kind: 'probe', projectId: 'prj_test' }, idempotencyKey: 'key-1' });
  const second = await workflow.submit({ body: { kind: 'probe', projectId: 'prj_test' }, idempotencyKey: 'key-1' });
  assert.equal(first.jobId, second.jobId);
  assert.equal(projects.jobs.length, 1);
  assert.equal(started.length, 2); // runner.start is idempotent on queued+running set; workflow always calls it
});

test('analyze requires owned uploaded video and binds baseRevision/methodVersion', async () => {
  const { workflow } = setup();
  await assert.rejects(workflow.submit({ body: { kind: 'analyze', projectId: 'prj_test' } }), { status: 400, code: 'INVALID_ANALYSIS_INPUT' });
  await assert.rejects(workflow.submit({ body: { kind: 'analyze', projectId: 'prj_test', assetId: 'ast_foreign' } }), { status: 404, code: 'ASSET_NOT_FOUND' });
  const job = await workflow.submit({ body: { kind: 'analyze', projectId: 'prj_test', assetId: 'ast_video' } });
  assert.deepEqual(job.input, { assetId: 'ast_video', baseRevision: 2, methodVersion: 'rgb24-sampled-v1' });
});

test('render binds current revision and existing track; conflicting idempotent reuse fails with 409', async () => {
  const { workflow, projects } = setup();
  await assert.rejects(workflow.submit({ body: { kind: 'render', projectId: 'prj_test', revision: 1, trackId: 'trk_v' } }), { status: 409, code: 'REVISION_CONFLICT' });
  await assert.rejects(workflow.submit({ body: { kind: 'render', projectId: 'prj_test', revision: 2, trackId: 'trk_missing' } }), { status: 400, code: 'INVALID_RENDER_TRACK' });
  const job = await workflow.submit({ body: { kind: 'render', projectId: 'prj_test', revision: 2, trackId: 'trk_v' }, idempotencyKey: 'render-1' });
  assert.deepEqual(job.input, { revision: 2, trackId: 'trk_v' });
  await assert.rejects(workflow.submit({ body: { kind: 'probe', projectId: 'prj_test' }, idempotencyKey: 'render-1' }), { status: 409, code: 'IDEMPOTENCY_KEY_CONFLICT' });
  assert.equal(projects.jobs.length, 1);
});

test('workflow maps Store creation rejection instead of returning an error object as a Job', async () => {
  const projects = fakeStore({ project: baseProject });
  projects.createJob = async () => ({ error: 'PROJECT_NOT_FOUND' });
  const started = [];
  const workflow = createJobWorkflow({ projects, jobRunner: { start(job) { started.push(job); } } });

  await assert.rejects(workflow.submit({ body: { kind: 'probe', projectId: 'prj_test' } }), { status: 404, code: 'PROJECT_NOT_FOUND' });
  assert.deepEqual(started, []);
});
