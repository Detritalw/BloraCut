// POST /api/jobs workflow: input validation, idempotency and scheduling.
// Extracted from src/api/app.js per docs/module-map.md (Job workflow row).
// Semantics must stay identical: same error codes/statuses/order of checks.

export class JobWorkflowError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export function createJobWorkflow({ projects, jobRunner }) {
  async function submit({ body, idempotencyKey }) {
    if (!body || typeof body !== 'object' || Array.isArray(body) || !['probe', 'analyze', 'proxy', 'render', 'agent'].includes(body.kind) || typeof body.projectId !== 'string') {
      throw new JobWorkflowError(400, 'INVALID_JOB', '任务类型或项目 ID 无效。');
    }
    if (!projects.get(body.projectId)) throw new JobWorkflowError(404, 'PROJECT_NOT_FOUND', '未找到该项目。');
    if (idempotencyKey !== undefined && (typeof idempotencyKey !== 'string' || idempotencyKey.length > 128 || !/^[\w.-]+$/.test(idempotencyKey))) {
      throw new JobWorkflowError(400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key 只能包含字母、数字、点、下划线和连字符，最多 128 字符。');
    }
    let analysisProject = null;
    if (body.kind === 'analyze') {
      if (typeof body.assetId !== 'string' || !body.assetId.startsWith('ast_')) throw new JobWorkflowError(400, 'INVALID_ANALYSIS_INPUT', 'analyze Job 必须提供已导入视频的 assetId。');
      analysisProject = projects.get(body.projectId);
      const owned = analysisProject?.assets.find((asset) => asset.assetId === body.assetId);
      if (!owned || owned.kind !== 'video' || !owned.storageName) throw new JobWorkflowError(404, 'ASSET_NOT_FOUND', '项目内未找到可分析的视频素材。');
    }
    if (body.kind === 'render') {
      const project = projects.get(body.projectId);
      if (!project || !Number.isSafeInteger(body.revision) || project.revision !== body.revision || typeof body.trackId !== 'string') throw new JobWorkflowError(409, 'REVISION_CONFLICT', '渲染任务必须绑定当前 revision 和明确的 trackId。');
      if (!project.timeline.tracks.some((track) => track.trackId === body.trackId)) throw new JobWorkflowError(400, 'INVALID_RENDER_TRACK', '渲染轨道不存在。');
    }
    const jobInput = body.kind === 'render' ? { revision: body.revision, trackId: body.trackId } : body.kind === 'analyze' ? { assetId: body.assetId, baseRevision: analysisProject.revision, methodVersion: 'rgb24-sampled-v1' } : {};
    const job = await projects.createJob({ projectId: body.projectId, kind: body.kind, idempotencyKey, input: jobInput });
    if (job?.error === 'IDEMPOTENCY_KEY_CONFLICT') throw new JobWorkflowError(409, 'IDEMPOTENCY_KEY_CONFLICT', '该 Idempotency-Key 已用于不同任务输入。');
    if (job?.error === 'PROJECT_NOT_FOUND') throw new JobWorkflowError(404, 'PROJECT_NOT_FOUND', '未找到该项目。');
    if (job?.error) throw new JobWorkflowError(400, job.error, '任务输入无效。');
    if (idempotencyKey && JSON.stringify(job.input ?? {}) !== JSON.stringify(jobInput)) throw new JobWorkflowError(409, 'IDEMPOTENCY_KEY_CONFLICT', '该 Idempotency-Key 已用于不同任务输入。');
    if (job.kind === 'render' && (job.input?.revision !== body.revision || job.input?.trackId !== body.trackId)) throw new JobWorkflowError(409, 'IDEMPOTENCY_KEY_CONFLICT', '该 Idempotency-Key 已用于不同的渲染输入。');
    jobRunner.start(job);
    return job;
  }

  return { submit };
}
