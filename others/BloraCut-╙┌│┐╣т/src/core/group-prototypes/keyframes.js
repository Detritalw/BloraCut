import { PROTOTYPE_VERSION, failure, validNumber } from './shared.js';

const EASING_TYPES = new Set(['linear', 'hold', 'cubicBezier']);

export function validateEasing(easing) {
  if (easing === undefined) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, easing: { type: 'linear' } };
  if (!easing || typeof easing !== 'object' || Array.isArray(easing) || !EASING_TYPES.has(easing.type)) return failure('INVALID_EASING', 'Easing must be linear, hold or a bounded cubicBezier.');
  if (easing.type !== 'cubicBezier') return { ok: true, prototypeVersion: PROTOTYPE_VERSION, easing: { type: easing.type } };
  const { x1, y1, x2, y2 } = easing;
  if (![x1, y1, x2, y2].every(validNumber) || x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) return failure('INVALID_EASING', 'cubicBezier x1/x2 must be finite and within [0, 1]; y1/y2 must be finite.');
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, easing: { type: 'cubicBezier', x1, y1, x2, y2 } };
}

export function validateKeyframes(frames, { valueMin = -Infinity, valueMax = Infinity } = {}) {
  if (!Array.isArray(frames) || frames.length === 0) return failure('INVALID_KEYFRAMES', 'At least one keyframe is required.');
  const normalized = [];
  for (const frame of frames) {
    if (!frame || !validNumber(frame.time) || !validNumber(frame.value) || frame.value < valueMin || frame.value > valueMax) return failure('INVALID_KEYFRAME_VALUE', 'Keyframe times/values must be finite and values within the supplied domain.');
    const easing = validateEasing(frame.easing);
    if (!easing.ok) return easing;
    normalized.push({ time: frame.time, value: frame.value, ...(frame.easing === undefined ? {} : { easing: easing.easing }) });
  }
  for (let index = 1; index < normalized.length; index += 1) if (normalized[index].time <= normalized[index - 1].time) return failure('NON_MONOTONIC_KEYFRAMES', 'Keyframe times must be strictly increasing.');
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, frames: normalized, timeUnit: 'opaque numeric prototype unit' };
}

function cubicBezierRatio(ratio, { x1, y1, x2, y2 }) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sample = (a, b, c, t) => ((a * t + b) * t + c) * t;
  let t = ratio;
  for (let index = 0; index < 8; index += 1) {
    const offset = sample(ax, bx, cx, t) - ratio;
    if (Math.abs(offset) < 1e-6) break;
    const slope = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(slope) < 1e-6) break;
    t = Math.min(1, Math.max(0, t - offset / slope));
  }
  const value = sample(ay, by, cy, t);
  return validNumber(value) ? value : ratio;
}

function applyEasing(ratio, easing = { type: 'linear' }) {
  if (easing.type === 'hold') return 0;
  if (easing.type === 'cubicBezier') return cubicBezierRatio(ratio, easing);
  return ratio;
}

export function evaluateKeyframes(frames, time, { outside = 'clamp', easing = true } = {}) {
  const validation = validateKeyframes(frames);
  if (!validation.ok) return validation;
  if (!validNumber(time) || !['clamp', 'error'].includes(outside)) return failure('INVALID_EVALUATION', 'Evaluation time or outside policy is invalid.');
  const list = validation.frames;
  const first = list[0];
  const last = list.at(-1);
  if (time < first.time || time > last.time) {
    if (outside === 'error') return failure('TIME_OUTSIDE_KEYFRAMES', 'Evaluation time is outside the keyframe range.');
    return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: time < first.time ? first.value : last.value, mode: 'clamped' };
  }
  for (let index = 0; index < list.length - 1; index += 1) {
    const left = list[index];
    const right = list[index + 1];
    if (time === left.time) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: left.value, mode: 'keyframe' };
    if (time === right.time) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: right.value, mode: 'keyframe' };
    if (time < right.time) {
      const ratio = (time - left.time) / (right.time - left.time);
      const eased = easing ? applyEasing(ratio, left.easing) : ratio;
      return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: left.value + (right.value - left.value) * eased, mode: 'interpolated' };
    }
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: last.value, mode: 'keyframe' };
}

export function evaluateLinearKeyframes(frames, time, { outside = 'clamp' } = {}) {
  return evaluateKeyframes(frames, time, { outside, easing: false });
}

export function validateCurveMapping(points, { valueMin = -Infinity, valueMax = Infinity } = {}) {
  const validation = validateKeyframes(points, { valueMin, valueMax });
  if (!validation.ok) return validation;
  if (validation.frames.length < 2) return failure('INSUFFICIENT_CURVE_POINTS', 'Curve mapping requires at least two points.');
  for (let index = 1; index < validation.frames.length; index += 1) if (validation.frames[index].value <= validation.frames[index - 1].value) return failure('NON_MONOTONIC_CURVE', 'Curve output values must be strictly increasing.');
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, points: validation.frames, timeUnit: 'opaque numeric prototype unit', mappingUnit: 'opaque numeric prototype unit' };
}

export function evaluateCurveMapping(points, sourceTime) {
  const validation = validateCurveMapping(points);
  if (!validation.ok) return validation;
  if (!validNumber(sourceTime)) return failure('INVALID_TIME', 'Source time must be finite.');
  const mapped = evaluateKeyframes(validation.points, sourceTime, { easing: false });
  return { ...mapped, sourceTime, mappingUnit: 'opaque numeric prototype unit' };
}
