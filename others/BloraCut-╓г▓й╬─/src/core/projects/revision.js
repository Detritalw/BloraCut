export function canAdvanceRevision(revision) {
  return Number.isSafeInteger(revision) && revision >= 0 && revision < Number.MAX_SAFE_INTEGER - 1;
}
