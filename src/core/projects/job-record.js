import { randomUUID } from 'node:crypto';

const clone = (value) => structuredClone(value);

export function createJobRecord(state, input) {
  const existing = input.idempotencyKey && state.jobs.find((job) => job.projectId === input.projectId && job.idempotencyKey === input.idempotencyKey);
  if (existing) return existing;
  const now = new Date().toISOString();
  const job = {
    schemaVersion: 1,
    jobId: `job_${randomUUID()}`,
    projectId: input.projectId,
    kind: input.kind,
    status: 'queued',
    progress: 0,
    sequence: 1,
    createdAt: now,
    error: null,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    ...(input.input ? { input: clone(input.input) } : {}),
  };
  job.events = [{ sequence: 1, type: 'snapshot', createdAt: now, progress: 0 }];
  state.jobs.push(job);
  return job;
}

export function transitionJobRecord(job, status, { progress, error, result } = {}) {
  if (!job) return null;
  if (['completed', 'failed', 'cancelled'].includes(job.status)) return { error: 'JOB_TERMINAL' };
  if (!['running', 'completed', 'failed'].includes(status)) return { error: 'INVALID_JOB_TRANSITION' };
  if (status === 'running' && job.status !== 'queued') return { error: 'INVALID_JOB_TRANSITION' };
  if (status !== 'running' && job.status !== 'running') return { error: 'INVALID_JOB_TRANSITION' };
  job.status = status;
  if (Number.isFinite(progress)) job.progress = Math.max(0, Math.min(1, progress));
  if (status === 'completed') job.progress = 1;
  if (error) job.error = String(error).slice(0, 500);
  if (status === 'completed' && result) job.result = clone(result);
  job.sequence += 1;
  const now = new Date().toISOString();
  if (['completed', 'failed'].includes(status)) job.finishedAt = now;
  job.events ??= [];
  job.events.push({ sequence: job.sequence, type: status, createdAt: now, progress: job.progress, ...(job.error ? { error: job.error } : {}) });
  return job;
}

export function cancelJobRecord(job) {
  if (!job) return null;
  if (job.status === 'queued' || job.status === 'running') {
    job.status = 'cancelled';
    job.sequence += 1;
    job.finishedAt = new Date().toISOString();
    job.events ??= [];
    job.events.push({ sequence: job.sequence, type: 'cancelled', createdAt: job.finishedAt });
  }
  return job;
}
