import { randomUUID } from 'node:crypto';
import { canAdvanceEventSequence } from './event-sequence.js';

const clone = (value) => structuredClone(value);

export function createJobRecord(state, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || typeof input.projectId !== 'string' || !input.projectId
    || typeof input.kind !== 'string' || !input.kind
    || (input.idempotencyKey !== undefined && (typeof input.idempotencyKey !== 'string' || !/^[\w.-]{1,128}$/.test(input.idempotencyKey)))
    || (input.input !== undefined && (!input.input || typeof input.input !== 'object' || Array.isArray(input.input)))) return { error: 'INVALID_JOB' };
  const existing = input.idempotencyKey && state.jobs.find((job) => job.projectId === input.projectId && job.idempotencyKey === input.idempotencyKey);
  if (existing) return existing.kind === input.kind && JSON.stringify(existing.input ?? {}) === JSON.stringify(input.input ?? {})
    ? existing
    : { error: 'IDEMPOTENCY_KEY_CONFLICT' };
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
  if (progress !== undefined && (!Number.isFinite(progress) || progress < 0 || progress > 1)) return { error: 'INVALID_JOB_PROGRESS' };
  if (error !== undefined && typeof error !== 'string') return { error: 'INVALID_JOB_ERROR' };
  if (status !== 'failed' && error !== undefined) return { error: 'INVALID_JOB_ERROR' };
  if (status === 'failed' && result !== undefined) return { error: 'INVALID_JOB_RESULT' };
  if (status === 'failed' && (typeof error !== 'string' || !error.trim())) return { error: 'INVALID_JOB_ERROR' };
  if (status === 'completed' && error !== undefined) return { error: 'INVALID_JOB_ERROR' };
  if (!canAdvanceEventSequence(job.sequence)) return { error: 'JOB_SEQUENCE_EXHAUSTED' };
  if (status === 'running' && !canAdvanceEventSequence(job.sequence + 1)) return { error: 'JOB_SEQUENCE_EXHAUSTED' };
  let clonedResult;
  if (status === 'completed' && result !== undefined) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return { error: 'INVALID_JOB_RESULT' };
    try { clonedResult = clone(result); } catch { return { error: 'INVALID_JOB_RESULT' }; }
  }
  job.status = status;
  if (progress !== undefined) job.progress = progress;
  if (status === 'completed') job.progress = 1;
  if (error) job.error = error.slice(0, 500);
  if (clonedResult) job.result = clonedResult;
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
    if (!canAdvanceEventSequence(job.sequence)) return { error: 'JOB_SEQUENCE_EXHAUSTED' };
    job.status = 'cancelled';
    job.sequence += 1;
    job.finishedAt = new Date().toISOString();
    job.events ??= [];
    job.events.push({ sequence: job.sequence, type: 'cancelled', createdAt: job.finishedAt });
  }
  return job;
}
