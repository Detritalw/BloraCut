const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

export function createAnalysisJobController({ api, onStatus = () => {}, onResult = () => {}, onError = () => {}, EventSourceClass = EventSource }) {
  let activeJobId = null;
  let activeEvents = null;
  let generation = 0;
  let submitting = false;

  function closeEvents() {
    if (activeEvents) { activeEvents.close(); activeEvents = null; }
  }

  function reset() {
    generation += 1;
    submitting = false;
    closeEvents();
    activeJobId = null;
  }

  function receive(job, eventId = '') {
    if (!job || !activeJobId || job.jobId !== activeJobId) return;
    onStatus(job, eventId);
    if (job.status === 'completed' && job.result) onResult(job.result);
    if (TERMINAL.has(job.status)) {
      closeEvents();
      activeJobId = null;
    }
  }

  async function start({ projectId, assetId }) {
    if (activeJobId || submitting) return null;
    submitting = true;
    const currentGeneration = generation;
    try {
      const { job } = await api('/api/jobs', { method: 'POST', headers: { 'idempotency-key': `analyze-${assetId}-${Date.now()}` }, body: JSON.stringify({ projectId, kind: 'analyze', assetId }) });
      if (currentGeneration !== generation) return null;
      activeJobId = job.jobId;
      receive(job);
      if (!activeJobId) return job;
      const events = new EventSourceClass(`/api/jobs/${encodeURIComponent(job.jobId)}/events`);
      activeEvents = events;
      const onEvent = (event) => {
        if (activeEvents !== events) { events.close(); return; }
        receive(JSON.parse(event.data), event.lastEventId);
      };
      for (const type of ['snapshot', 'running', 'completed', 'failed', 'cancelled']) events.addEventListener(type, onEvent);
      events.onerror = async () => {
        if (activeEvents !== events || activeJobId !== job.jobId) { events.close(); return; }
        try {
          const { job: current } = await api(`/api/jobs/${encodeURIComponent(job.jobId)}`);
          if (currentGeneration === generation) receive(current);
        } catch (error) {
          if (currentGeneration === generation && activeJobId === job.jobId) onError(error);
        }
      };
      return job;
    } catch (error) {
      if (currentGeneration === generation) onError(error);
      return null;
    } finally {
      if (currentGeneration === generation) submitting = false;
    }
  }

  async function cancel() {
    if (!activeJobId) return null;
    const jobId = activeJobId;
    const currentGeneration = generation;
    try {
      const { job } = await api(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST', body: '{}' });
      if (currentGeneration === generation && activeJobId === jobId) receive(job);
      return job;
    } catch (error) {
      if (currentGeneration === generation && activeJobId === jobId) onError(error);
      return null;
    }
  }

  return { start, cancel, reset, activeJobId: () => activeJobId };
}
