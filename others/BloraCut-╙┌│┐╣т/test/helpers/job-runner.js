export function fakeProjects({ project } = {}) {
  const jobs = new Map();
  return {
    jobs,
    get(projectId) { return project?.projectId === projectId ? structuredClone(project) : null; },
    getJob(jobId) { return jobs.has(jobId) ? structuredClone(jobs.get(jobId)) : null; },
    async transitionJob(jobId, status, input = {}) {
      const job = jobs.get(jobId);
      if (!job || ['completed', 'failed', 'cancelled'].includes(job.status)) return { error: 'JOB_TERMINAL' };
      job.status = status;
      if (status === 'completed') Object.assign(job, { result: input.result, progress: 1 });
      if (status === 'failed') job.error = input.error;
      return structuredClone(job);
    },
    async completeAnalysisJob(jobId, result, revision) {
      const job = jobs.get(jobId);
      if (job.status === 'cancelled') return { error: 'JOB_CANCELLED' };
      job.status = 'completed'; job.result = structuredClone(result); job.baseRevision = revision;
      return { job: structuredClone(job), advisory: null };
    },
  };
}

export const runnerProject = { projectId: 'prj_test', revision: 3, assets: [{ assetId: 'ast_video', kind: 'video', storageName: 'ast_video.mp4', streams: [] }], timeline: { tracks: [] } };

export const tickRunner = () => new Promise((resolve) => setImmediate(resolve));
