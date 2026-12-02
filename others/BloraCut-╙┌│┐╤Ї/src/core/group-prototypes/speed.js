import { PROTOTYPE_VERSION, failure, validNumber } from './shared.js';

export function estimateConstantSpeedDuration({ sourceInSec = 0, sourceOutSec, rate }) {
  if (![sourceInSec, sourceOutSec, rate].every(validNumber)) return failure('INVALID_NUMBER', 'Trim times and rate must be finite numbers.');
  if (sourceInSec < 0 || sourceOutSec <= sourceInSec || rate <= 0) return failure('OUT_OF_RANGE', 'Require 0 ≤ sourceInSec < sourceOutSec and rate > 0.');
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, rate, sourceDurationSec: sourceOutSec - sourceInSec, outputDurationSec: (sourceOutSec - sourceInSec) / rate };
}

export function suggestConstantSpeed({ sourceDurationSec, targetDurationSec, minRate, maxRate }) {
  if (![sourceDurationSec, targetDurationSec, minRate, maxRate].every(validNumber)) return failure('INVALID_NUMBER', 'Durations and rate bounds must be finite numbers.');
  if (sourceDurationSec <= 0 || targetDurationSec <= 0 || minRate <= 0 || maxRate < minRate) return failure('OUT_OF_RANGE', 'Durations and rate bounds must be positive, with maxRate ≥ minRate.');
  const rate = sourceDurationSec / targetDurationSec;
  if (rate < minRate || rate > maxRate) return failure('TARGET_OUTSIDE_RATE_BOUNDS', 'Target duration implies a rate outside the supplied bounds.');
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, rate, sourceDurationSec, targetDurationSec, outputDurationSec: sourceDurationSec / rate };
}

export function factorAtempo(rate, { minFactor = 0.5, maxFactor = 2 } = {}) {
  if (![rate, minFactor, maxFactor].every(validNumber)) return failure('INVALID_NUMBER', 'Rate and factor bounds must be finite numbers.');
  if (rate <= 0 || minFactor <= 0 || maxFactor < minFactor || minFactor > 1 || maxFactor < 1) return failure('OUT_OF_RANGE', 'Require rate > 0 and factor bounds that include 1.');
  const factors = [];
  let remainder = rate;
  while (remainder > maxFactor + Number.EPSILON) { factors.push(maxFactor); remainder /= maxFactor; }
  while (remainder < minFactor - Number.EPSILON) { factors.push(minFactor); remainder /= minFactor; }
  factors.push(remainder);
  const product = factors.reduce((result, factor) => result * factor, 1);
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, rate, factors, product };
}
