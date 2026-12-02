export function createJobRunner({ projects, workers = {}, logger }) {
  const running = new Map();
  const workerRegistry = Object.freeze({ ...workers });
  let closed = false;

  function start(job) {
    const worker = job && workerRegistry[job.kind];
    if (closed || !worker || typeof worker.run !== 'function' || job.status !== 'queued' || running.has(job.jobId)) return false;
    const controller = new AbortController();
    running.set(job.jobId, { controller, worker });
    queueMicrotask(() => execute(job, worker, controller));
    return true;
  }

  async function execute(job, worker, controller) {
    try {
      const transition = await projects.transitionJob(job.jobId, 'running', { progress: 0.05 });
      if (!transition || transition.error || controller.signal.aborted) return;
      const current = projects.getJob(job.jobId);
      if (!current || current.status !== 'running') return;
      await worker.run({ job, projects, signal: controller.signal, logger });
    } catch (error) {
      await recordFailure(job, worker, error);
    } finally {
      running.delete(job.jobId);
    }
  }

  async function recordFailure(job, worker, error) {
    try {
      if (projects.getJob(job.jobId)?.status === 'cancelled') return;
    } catch (lookupError) {
      logger?.warn({ event: 'job.failure.status_lookup_failed', jobId: job.jobId, message: lookupError.message });
      return;
    }

    const failure = mapFailure(worker, error);
    try {
      const transition = await projects.transitionJob(job.jobId, 'failed', { error: `${failure.code}: ${failure.message}` });
      if (transition?.error) logger?.warn({ event: 'job.failure.transition_rejected', jobId: job.jobId, code: transition.error });
    } catch (transitionError) {
      logger?.error({ event: 'job.failure.transition_failed', jobId: job.jobId, message: transitionError.message });
    }
  }

  function mapFailure(worker, error) {
    const fallback = { code: 'JOB_FAILED', message: '任务执行失败。' };
    try {
      const failure = worker.failure?.(error) ?? fallback;
      return typeof failure.code === 'string' && typeof failure.message === 'string' ? failure : fallback;
    } catch {
      return fallback;
    }
  }

  function cancel(jobId) {
    const active = running.get(jobId);
    if (!active) return false;
    const { controller, worker } = active;
    controller.abort();
    try { worker.cancel?.(jobId); } catch (error) { logger?.warn({ event: 'job.cancel.worker_error', jobId, message: error.message }); }
    return true;
  }

  function close() {
    if (closed) return;
    closed = true;
    for (const [jobId, { controller, worker }] of running) {
      controller.abort();
      try { worker.cancel?.(jobId); } catch (error) { logger?.warn({ event: 'job.cancel.worker_error', jobId, message: error.message }); }
    }
  }

  return { start, cancel, close, runningCount: () => running.size };
}
