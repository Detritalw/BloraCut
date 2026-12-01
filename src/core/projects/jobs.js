import { getJobEventsRecord } from './job-events.js';
import { cancelJobRecord, createJobRecord, transitionJobRecord } from './job-record.js';

const clone = (value) => structuredClone(value);

export function createJobOperations({ getJob, getJobs, getState, getProject, mutate, createAdvisory }) {
  return {
    createJob(input) { return mutate(() => createJobRecord(getState(), input)); },
    completeAnalysisJob(jobId, result, baseRevision) {
      return mutate(() => completeAnalysisJobRecord(getState(), jobId, result, baseRevision, clone, getProject, createAdvisory));
    },
    listJobs(projectId) { return clone(getJobs().filter((job) => !projectId || job.projectId === projectId)); },
    getJob(jobId) { const job = getJob(jobId); return job ? clone(job) : null; },
    transitionJob(jobId, status, { progress, error, result } = {}) {
      return mutate(() => transitionJobRecord(getJob(jobId), status, { progress, error, result }));
    },
    cancelJob(jobId) { return mutate(() => cancelJobRecord(getJob(jobId))); },
    getJobEvents(jobId, afterSequence = 0) { return getJobEventsRecord(getJob(jobId), afterSequence); },
  };
}
export function completeAnalysisJobRecord(state, jobId, result, baseRevision, cloneValue, getProject, createAdvisory) {
  const job = state.jobs.find((item) => item.jobId === jobId);
  if (!job) return { error: 'JOB_NOT_FOUND' };
  if (job.status === 'cancelled') return { error: 'JOB_CANCELLED' };
  if (job.status !== 'running' || job.kind !== 'analyze') return { error: 'INVALID_JOB_TRANSITION' };
  const project = getProject(job.projectId);
  if (!project) return { error: 'PROJECT_NOT_FOUND' };
  const advisory = createAdvisory?.(project, job, result, baseRevision, cloneValue) ?? null;
  job.result = { ...cloneValue(result), ...(advisory ? { advisoryId: advisory.advisoryId, advisoryStatus: advisory.status } : {}) };
  job.status = 'completed'; job.progress = 1; job.finishedAt = new Date().toISOString(); job.sequence += 1;
  job.events ??= [];
  job.events.push({ sequence: job.sequence, type: 'completed', createdAt: job.finishedAt, progress: 1 });
  return { job, advisory };
}
