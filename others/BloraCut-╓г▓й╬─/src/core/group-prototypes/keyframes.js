import { PROTOTYPE_VERSION, failure, validNumber } from './shared.js';

const EASING_TYPES = new Set(['linear', 'hold', 'cubicBezier']);

function validBound(value) {
  return typeof value === 'number' && !Number.isNaN(value);
}

function validEasing(easing) {
  if (easing === undefined || easing === null) return true;
  if (typeof easing !== 'object' || !EASING_TYPES.has(easing.type)) return false;
  if (easing.type !== 'cubicBezier') return true;
  return [easing.x1, easing.x2].every((value) => validNumber(value) && value >= 0 && value <= 1)
    && [easing.y1, easing.y2].every(validNumber);
}

function normalizedFrames(frames) {
  return frames.map(({ time, value, easing }) => (easing ? { time, value, easing: { ...easing } } : { time, value }));
}

export function validateKeyframes(frames, { valueMin = -Infinity, valueMax = Infinity } = {}) {
  if (!Array.isArray(frames) || frames.length === 0) return failure('INVALID_KEYFRAMES', 'At least one keyframe is required.');
  if (!validBound(valueMin) || !validBound(valueMax) || valueMin > valueMax) return failure('INVALID_VALUE_DOMAIN', 'Keyframe value domain must be numeric and ordered.');
  const invalid = frames.some((frame) => !frame || !validNumber(frame.time) || !validNumber(frame.value)
    || frame.value < valueMin || frame.value > valueMax || !validEasing(frame.easing));
  if (invalid) return failure('INVALID_KEYFRAME_VALUE', 'Keyframe times/values/easing must be finite, valid and within the supplied domain.');
  for (let index = 1; index < frames.length; index += 1) {
    if (frames[index].time <= frames[index - 1].time) return failure('NON_MONOTONIC_KEYFRAMES', 'Keyframe times must be strictly increasing.');
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, frames: normalizedFrames(frames), timeUnit: 'opaque numeric prototype unit' };
}

function cubicBezierEase(easing, ratio) {
  if (ratio <= 0) return 0;
  if (ratio >= 1) return 1;
  const { x1, y1, x2, y2 } = easing;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const ey = 3 * y1;
  const by = 3 * (y2 - y1) - ey;
  const ay = 1 - ey - by;
  const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t) => ((ay * t + by) * t + ey) * t;
  let t = ratio;
  for (let iteration = 0; iteration < 8; iteration += 1) {
    const distance = sampleX(t) - ratio;
    if (Math.abs(distance) < 1e-6) return sampleY(t);
    const derivative = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(derivative) < 1e-6) break;
    t -= distance / derivative;
  }
  let low = 0;
  let high = 1;
  for (let iteration = 0; iteration < 24; iteration += 1) {
    const x = sampleX(t);
    if (Math.abs(x - ratio) < 1e-6) return sampleY(t);
    if (x < ratio) low = t; else high = t;
    t = (low + high) / 2;
  }
  return sampleY(t);
}

function easedRatio(left, right, time) {
  const ratio = (time - left.time) / (right.time - left.time);
  const easing = left.easing ?? { type: 'linear' };
  if (easing.type === 'hold') return null;
  return easing.type === 'cubicBezier' ? cubicBezierEase(easing, ratio) : ratio;
}

export function evaluateKeyframes(frames, time, { outside = 'clamp', valueMin = -Infinity, valueMax = Infinity } = {}) {
  if (!validBound(valueMin) || !validBound(valueMax) || valueMin > valueMax) return failure('INVALID_VALUE_DOMAIN', 'Keyframe value domain must be numeric and ordered.');
  const validation = validateKeyframes(frames);
  if (!validation.ok) return validation;
  if (!validNumber(time) || !['clamp', 'error'].includes(outside)) return failure('INVALID_EVALUATION', 'Evaluation time or outside policy is invalid.');
  const normalize = (value) => Math.min(valueMax, Math.max(valueMin, value));
  const normalized = validation.frames;
  const first = normalized[0];
  const last = normalized.at(-1);
  if (time < first.time || time > last.time) {
    if (outside === 'error') return failure('TIME_OUTSIDE_KEYFRAMES', 'Evaluation time is outside the keyframe range.');
    return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: normalize(time < first.time ? first.value : last.value), mode: 'clamped' };
  }
  for (let index = 0; index < normalized.length - 1; index += 1) {
    const left = normalized[index];
    const right = normalized[index + 1];
    if (time === left.time) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: normalize(left.value), mode: 'keyframe' };
    if (time < right.time) {
      const ratio = easedRatio(left, right, time);
      if (ratio === null) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: normalize(left.value), mode: 'held' };
      const value = left.value + (right.value - left.value) * ratio;
      return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: normalize(value), mode: 'interpolated' };
    }
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, value: normalize(last.value), mode: 'keyframe' };
}

export function evaluateLinearKeyframes(frames, time, options = {}) {
  if (!Array.isArray(frames)) return failure('INVALID_KEYFRAMES', 'At least one keyframe is required.');
  return evaluateKeyframes(frames.map(({ time: frameTime, value }) => ({ time: frameTime, value })), time, options);
}

function monotoneTangents(frames) {
  const slopes = frames.slice(1).map((frame, index) => (frame.value - frames[index].value) / (frame.time - frames[index].time));
  const tangents = [slopes[0]];
  for (let index = 1; index < frames.length - 1; index += 1) {
    const left = slopes[index - 1];
    const right = slopes[index];
    if (left * right <= 0) { tangents.push(0); continue; }
    const leftSpan = frames[index].time - frames[index - 1].time;
    const rightSpan = frames[index + 1].time - frames[index].time;
    const weightLeft = 2 * rightSpan + leftSpan;
    const weightRight = rightSpan + 2 * leftSpan;
    tangents.push((weightLeft + weightRight) / (weightLeft / left + weightRight / right));
  }
  tangents.push(slopes.at(-1));
  return tangents;
}

function evaluateMonotoneCubic(frames, time) {
  if (frames.length === 1) return frames[0].value;
  let index = frames.length - 2;
  for (let cursor = 0; cursor < frames.length - 1; cursor += 1) {
    if (time <= frames[cursor + 1].time) { index = cursor; break; }
  }
  const left = frames[index];
  const right = frames[index + 1];
  const tangents = monotoneTangents(frames);
  const span = right.time - left.time;
  const ratio = (time - left.time) / span;
  const ratio2 = ratio * ratio;
  const ratio3 = ratio2 * ratio;
  const h00 = 2 * ratio3 - 3 * ratio2 + 1;
  const h10 = ratio3 - 2 * ratio2 + ratio;
  const h01 = -2 * ratio3 + 3 * ratio2;
  const h11 = ratio3 - ratio2;
  return h00 * left.value + h10 * span * tangents[index] + h01 * right.value + h11 * span * tangents[index + 1];
}

export function evaluateCurveMapping(points, sourceTime, { interpolation = 'linear', outside = 'clamp', outputMin = -Infinity, outputMax = Infinity } = {}) {
  const validation = validateKeyframes(points, { valueMin: outputMin, valueMax: outputMax });
  if (!validation.ok) return validation;
  if (!validNumber(sourceTime) || !['linear', 'monotoneCubic'].includes(interpolation)) return failure('INVALID_CURVE', 'Curve interpolation or source time is invalid.');
  for (let index = 1; index < validation.frames.length; index += 1) {
    if (validation.frames[index].value <= validation.frames[index - 1].value) return failure('NON_MONOTONIC_CURVE', 'Curve output values must be strictly increasing.');
  }
  const mapped = evaluateKeyframes(validation.frames, sourceTime, { outside, valueMin: outputMin, valueMax: outputMax });
  if (!mapped.ok) return mapped;
  const raw = interpolation === 'monotoneCubic' && mapped.mode !== 'clamped'
    ? evaluateMonotoneCubic(validation.frames, sourceTime)
    : mapped.value;
  const value = Math.min(outputMax, Math.max(outputMin, raw));
  return { ...mapped, value, sourceTime, interpolation, mappingUnit: 'opaque numeric prototype unit' };
}