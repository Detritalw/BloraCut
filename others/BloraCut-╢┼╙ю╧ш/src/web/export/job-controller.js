export function createExportJobController({ api, onProgress = () => {}, onFinish = () => {}, onError = () => {}, EventSourceClass = EventSource, schedule = setTimeout, cancelSchedule = clearTimeout }) {
  let activeJob = null;
  let activeEvents = null;
  let pollTimer = null;
  let generation = 0;
  let submitting = false;

  function stop() {
    if (activeEvents) { activeEvents.close(); activeEvents = null; }
    if (pollTimer) { cancelSchedule(pollTimer); pollTimer = null; }
  }

  function finish(job) {
    stop();
    activeJob = null;
    onFinish(job);
  }

  async function poll(jobId) {
    try {
      const { job } = await api(`/api/jobs/${encodeURIComponent(jobId)}`);
      if (activeJob !== jobId) return;
      onProgress(job);
      if (['completed', 'failed', 'cancelled'].includes(job.status)) return finish(job);
      pollTimer = schedule(() => poll(jobId), 400);
    } catch (error) {
      if (activeJob !== jobId) return;
      stop();
      activeJob = null;
      onError(error);
    }
  }

  async function start({ projectId, revision, trackId, onSubmitError = onError }) {
    if (activeJob || submitting) return null;
    submitting = true;
    const currentGeneration = generation;
    try {
      const { job } = await api('/api/jobs', {
        method: 'POST',
        headers: { 'idempotency-key': `render-${projectId}-${revision}-${trackId}-${Date.now()}` },
        body: JSON.stringify({ projectId, kind: 'render', revision, trackId }),
      });
      if (currentGeneration !== generation) return null;
      activeJob = job.jobId;
      onProgress(job);
      const events = new EventSourceClass(`/api/jobs/${encodeURIComponent(job.jobId)}/events`);
      activeEvents = events;
      const onEvent = (event) => {
        if (activeEvents !== events) { events.close(); return; }
        const current = JSON.parse(event.data);
        onProgress(current);
        if (['completed', 'failed', 'cancelled'].includes(current.status)) finish(current);
      };
      for (const type of ['snapshot', 'running', 'completed', 'failed', 'cancelled']) events.addEventListener(type, onEvent);
      events.onerror = () => {
        if (activeEvents === events && activeJob) {
          events.close();
          activeEvents = null;
          poll(activeJob);
        }
      };
      return job;
    } catch (error) {
      if (currentGeneration !== generation) return null;
      stop();
      activeJob = null;
      await onSubmitError(error);
      return null;
    } finally {
      if (currentGeneration === generation) submitting = false;
    }
  }

  async function cancel() {
    if (!activeJob) return null;
    const jobId = activeJob;
    const currentGeneration = generation;
    try {
      const { job } = await api(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST', body: '{}' });
      if (currentGeneration !== generation || activeJob !== jobId) return null;
      onProgress(job);
      if (['completed', 'failed', 'cancelled'].includes(job.status)) finish(job);
      return job;
    } catch (error) {
      if (currentGeneration !== generation || activeJob !== jobId) return null;
      onError(error);
      return null;
    }
  }

  function close() {
    generation += 1;
    submitting = false;
    stop();
    activeJob = null;
  }

  return { start, cancel, close, activeJobId: () => activeJob };
}
