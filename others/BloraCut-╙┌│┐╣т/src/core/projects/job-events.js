const clone = (value) => structuredClone(value);

export function getJobEventsRecord(job, afterSequence = 0) {
  if (!job) return null;
  if (!Number.isSafeInteger(afterSequence) || afterSequence < 0) return { error: 'INVALID_EVENT_SEQUENCE' };
  const events = (job.events ?? [{ sequence: job.sequence, type: 'snapshot' }])
    .filter((event) => event.sequence > afterSequence);
  if (events.length === 0) return [];
  const snapshot = clone(job);
  delete snapshot.events;
  return events.map((event) => ({ ...clone(event), job: clone(snapshot) }));
}
