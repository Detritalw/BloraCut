const clone = (value) => structuredClone(value);

export function getJobEventsRecord(job, afterSequence = 0) {
  if (!job) return null;
  return clone((job.events ?? [{ sequence: job.sequence, type: 'snapshot' }])
    .filter((event) => event.sequence > afterSequence)
    .map((event) => ({ ...event, job: { ...clone(job), events: undefined } })));
}
