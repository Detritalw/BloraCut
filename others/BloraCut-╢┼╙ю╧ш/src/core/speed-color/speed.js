import {
  PROTOTYPE_VERSION, SPEED_POLICY, failure, isNonEmptyString, isValidSpeedRate, roundNumber, success, validNumber,
} from './contracts.js';

export function normalizeSpeedRate(rate, policy = SPEED_POLICY) {
  if (!validNumber(rate)) return failure('INVALID_NUMBER', 'Rate must be a finite number.');
  if (!validNumber(policy?.minRate) || !validNumber(policy?.maxRate) || policy.minRate <= 0 || policy.maxRate < policy.minRate) {
    return failure('INVALID_POLICY', 'Rate bounds must be finite and include a positive interval.');
  }
  if (!isValidSpeedRate(rate, policy)) return failure('OUT_OF_RANGE', `Rate must be between ${policy.minRate}× and ${policy.maxRate}×.`);
  return success({ rate: roundNumber(rate, policy.precision) });
}

export function computeAtempoChain(rate, { minFactor = SPEED_POLICY.minAtempoFactor, maxFactor = SPEED_POLICY.maxAtempoFactor } = {}) {
  if (![rate, minFactor, maxFactor].every(validNumber)) return failure('INVALID_NUMBER', 'Rate and atempo factor bounds must be finite numbers.');
  if (rate <= 0 || minFactor <= 0 || maxFactor < minFactor || minFactor > 1 || maxFactor < 1) {
    return failure('OUT_OF_RANGE', 'Require rate > 0 and atempo factor bounds that include 1.');
  }
  const factors = [];
  let remainder = rate;
  while (remainder > maxFactor + Number.EPSILON) {
    factors.push(maxFactor);
    remainder /= maxFactor;
  }
  while (remainder < minFactor - Number.EPSILON) {
    factors.push(minFactor);
    remainder /= minFactor;
  }
  factors.push(remainder);
  const product = factors.reduce((result, factor) => result * factor, 1);
  return success({
    rate: roundNumber(rate),
    factors: factors.map((factor) => roundNumber(factor)),
    product: roundNumber(product),
    minFactor,
    maxFactor,
  });
}

export function computeSpeedPlan({
  sourceInSec = 0, sourceOutSec, rate, policy = SPEED_POLICY,
  minRate, maxRate, minAtempoFactor, maxAtempoFactor,
} = {}) {
  if (![sourceInSec, sourceOutSec].every(validNumber)) return failure('INVALID_NUMBER', 'Trim times must be finite numbers.');
  if (sourceInSec < 0 || sourceOutSec <= sourceInSec) return failure('OUT_OF_RANGE', 'Require 0 ≤ sourceInSec < sourceOutSec.');
  if ((minRate !== undefined && !validNumber(minRate)) || (maxRate !== undefined && !validNumber(maxRate))) {
    return failure('INVALID_NUMBER', 'Rate bounds must be finite numbers.');
  }
  if ((minAtempoFactor !== undefined && !validNumber(minAtempoFactor)) || (maxAtempoFactor !== undefined && !validNumber(maxAtempoFactor))) {
    return failure('INVALID_NUMBER', 'Atempo factor bounds must be finite numbers.');
  }
  const effectivePolicy = {
    ...policy,
    ...(validNumber(minRate) ? { minRate } : {}),
    ...(validNumber(maxRate) ? { maxRate } : {}),
  };
  const normalized = normalizeSpeedRate(rate, effectivePolicy);
  if (!normalized.ok) return normalized;
  const atempo = computeAtempoChain(rate, {
    minFactor: validNumber(minAtempoFactor) ? minAtempoFactor : policy.minAtempoFactor,
    maxFactor: validNumber(maxAtempoFactor) ? maxAtempoFactor : policy.maxAtempoFactor,
  });
  if (!atempo.ok) return atempo;
  const sourceDurationSec = roundNumber(sourceOutSec - sourceInSec, policy.precision);
  const outputDurationSec = roundNumber(sourceDurationSec / normalized.rate, policy.precision);
  return success({
    speed: { type: 'constant', rate: normalized.rate },
    sourceDurationSec,
    outputDurationSec,
    timelineDurationSec: outputDurationSec,
    audio: normalized.rate === 1
      ? { mode: 'source', factors: [1], product: 1 }
      : { mode: 'atempo', factors: atempo.factors, product: atempo.product },
  });
}

export function estimateConstantSpeedDuration({ sourceInSec = 0, sourceOutSec, rate }) {
  const plan = computeSpeedPlan({ sourceInSec, sourceOutSec, rate });
  if (!plan.ok) return plan;
  return {
    ok: true,
    schemaVersion: plan.schemaVersion,
    prototypeVersion: PROTOTYPE_VERSION,
    speed: plan.speed,
    rate: plan.speed.rate,
    sourceDurationSec: plan.sourceDurationSec,
    outputDurationSec: plan.outputDurationSec,
  };
}

export function suggestConstantSpeed({ sourceDurationSec, targetDurationSec, minRate, maxRate }) {
  if (![sourceDurationSec, targetDurationSec].every(validNumber)) return failure('INVALID_NUMBER', 'Durations must be finite numbers.');
  if (sourceDurationSec <= 0 || targetDurationSec <= 0) return failure('OUT_OF_RANGE', 'Durations must be positive.');
  if ((minRate !== undefined && !validNumber(minRate)) || (maxRate !== undefined && !validNumber(maxRate))) {
    return failure('INVALID_NUMBER', 'Rate bounds must be finite numbers.');
  }
  const policy = {
    ...SPEED_POLICY,
    ...(validNumber(minRate) ? { minRate } : {}),
    ...(validNumber(maxRate) ? { maxRate } : {}),
  };
  if (policy.maxRate < policy.minRate) return failure('OUT_OF_RANGE', 'Require maxRate ≥ minRate.');
  const rawRate = sourceDurationSec / targetDurationSec;
  const normalized = normalizeSpeedRate(rawRate, policy);
  if (!normalized.ok) {
    return normalized.error.code === 'OUT_OF_RANGE'
      ? failure('TARGET_OUTSIDE_RATE_BOUNDS', 'Target duration implies a rate outside the supplied bounds.')
      : normalized;
  }
  const outputDurationSec = roundNumber(sourceDurationSec / normalized.rate);
  return success({
    rate: normalized.rate,
    speed: { type: 'constant', rate: normalized.rate },
    sourceDurationSec,
    targetDurationSec,
    outputDurationSec,
  });
}

export function factorAtempo(rate, options) {
  return computeAtempoChain(rate, options);
}

export function buildClipSpeedOperation({ clipId, rate, policy = SPEED_POLICY } = {}) {
  if (!isNonEmptyString(clipId)) return failure('INVALID_CLIP_ID', 'clipId must be a non-empty string.');
  const normalized = normalizeSpeedRate(rate, policy);
  if (!normalized.ok) return normalized;
  return success({
    operation: {
      op: 'clip.speed.set',
      clipId,
      speed: { type: 'constant', rate: normalized.rate },
    },
  });
}