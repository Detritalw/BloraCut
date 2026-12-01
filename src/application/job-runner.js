export function createJobRunner({ projects, workers = {}, logger }) {
  const running = new Map();
  const workerRegistry = Object.freeze({ ...workers });

  function start(job) {
    const worker = job && workerRegistry[job.kind];
    if (!worker || typeof worker.run !== 'function' || job.status !== 'queued' || running.has(job.jobId)) return false;
    const controller = new AbortController();
    running.set(job.jobId, { controller, worker });
    queueMicrotask(async () => {
      try {
        const transition = await projects.transitionJob(job.jobId, 'running', { progress: 0.05 });
        if (!transition || transition.error) return;
        await worker.run({ job, projects, signal: controller.signal, logger });
      } catch (error) {
        if (projects.getJob(job.jobId)?.status === 'cancelled') return;
        let failure = { code: 'JOB_FAILED', message: '任务执行失败。' };
        try { failure = worker.failure?.(error) ?? failure; } catch {}
        if (typeof failure.code !== 'string' || typeof failure.message !== 'string') failure = { code: 'JOB_FAILED', message: '任务执行失败。' };
        const failed = await projects.transitionJob(job.jobId, 'failed', { error: `${failure.code}: ${failure.message}` });
        if (failed?.error) logger?.warn({ event: 'job.failure.transition_rejected', jobId: job.jobId, code: failed.error });
      } finally { running.delete(job.jobId); }
    });
    return true;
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
    for (const [jobId, { controller, worker }] of running) {
      controller.abort();
      try { worker.cancel?.(jobId); } catch (error) { logger?.warn({ event: 'job.cancel.worker_error', jobId, message: error.message }); }
    }
  }

  return { start, cancel, close, runningCount: () => running.size };
}
