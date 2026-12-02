import { PROTOTYPE_VERSION, failure, validNumber } from './shared.js';

export function validateKeyframes(frames, { valueMin = -Infinity, valueMax = Infinity } = {}) {
  if (!Array.isArray(frames) || frames.length === 0) return failure('INVALID_KEYFRAMES', 'At least one keyframe is required.');
  if (frames.some((frame) => !frame || !validNumber(frame.time) || !validNumber(frame.value) || frame.value < valueMin || frame.value > valueMax)) return failure('INVALID_KEYFRAME_VALUE', 'Keyframe times/values must be finite and values within the supplied domain.');
  for (let index = 1; index < frames.length; index += 1) if (frames[index].time <= frames[index - 1].time) return failure('NON_MONOTONIC_KEYFRAMES', 'Keyframe times must be strictly increasing.');
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, frames: frames.map(({ time, value }) => ({ time, value })), timeUnit: 'opaque numeric prototype unit' };
}

export function evaluateLinearKeyframes(frames, time, { outside = 'clamp' } = {}) {
  const validation = validateKeyframes(frames);
  if (!validation.ok) return validation;
  if (!validNumber(time) || !['clamp', 'error'].includes(outside)) return failure('INVALID_EVALUATION', 'Evaluation time or outside policy is invalid.');
  const first = validation.frames[0];
  const last = validation.frames.at(-1);
  if (time < first.time || time > last.time) {
    if (outside === 'error') return failure('TIME_OUTSIDE_KEYFRAMES', 'Evaluation time is outside the keyframe range.');
    return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: time < first.time ? first.value : last.value, mode: 'clamped' };
  }
  for (let index = 0; index < validation.frames.length - 1; index += 1) {
    const left = validation.frames[index];
    const right = validation.frames[index + 1];
    if (time === left.time) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: left.value, mode: 'keyframe' };
    if (time <= right.time) {
      const ratio = (time - left.time) / (right.time - left.time);
      return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: left.value + (right.value - left.value) * ratio, mode: 'interpolated' };
    }
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: last.value, mode: 'keyframe' };
}

export function evaluateCurveMapping(points, sourceTime) {
  const validation = validateKeyframes(points);
  if (!validation.ok) return validation;
  if (!validNumber(sourceTime)) return failure('INVALID_TIME', 'Source time must be finite.');
  for (let index = 1; index < validation.frames.length; index += 1) if (validation.frames[index].value <= validation.frames[index - 1].value) return failure('NON_MONOTONIC_CURVE', 'Curve output values must be strictly increasing.');
  const mapped = evaluateLinearKeyframes(validation.frames, sourceTime);
  return { ...mapped, sourceTime, mappingUnit: 'opaque numeric prototype unit' };
}
