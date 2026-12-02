export function canAdvanceEventSequence(sequence) {
  return Number.isSafeInteger(sequence) && sequence >= 0 && sequence < Number.MAX_SAFE_INTEGER - 1;
}
