const PROTOTYPE_VERSION = 1;

function validNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function failure(code, message) {
  return { ok: false, prototypeVersion: PROTOTYPE_VERSION, error: { code, message } };
}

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
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, rate, factors, product };
}

export function normalizeColorDraft(input, ranges, { mode = 'reject' } = {}) {
  if (!input || typeof input !== 'object' || !ranges || typeof ranges !== 'object') return failure('INVALID_INPUT', 'Color input and ranges are required.');
  if (!['reject', 'clamp'].includes(mode)) return failure('INVALID_MODE', 'Mode must be reject or clamp.');
  const values = {};
  const adjusted = [];
  for (const key of ['brightness', 'contrast', 'saturation', 'temperature']) {
    const range = ranges[key];
    const value = input[key] ?? range?.default;
    if (!range || !validNumber(range.min) || !validNumber(range.max) || range.min > range.max || !validNumber(value)) return failure('INVALID_COLOR_PARAMETER', `Missing or invalid range/value for ${key}.`);
    if (value < range.min || value > range.max) {
      if (mode === 'reject') return failure('COLOR_OUT_OF_RANGE', `${key} is outside the caller-supplied range.`);
      values[key] = Math.max(range.min, Math.min(range.max, value));
      adjusted.push(key);
    } else values[key] = value;
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, values, adjusted, units: 'caller-defined' };
}

const METRIC_LIMITS = { brightness: [0, 1], saturation: [0, 1], contrast: [0, 1], temperature: [-1, 1] };
const REQUIRED_RECOMMENDATION_METRICS = ['brightness', 'saturation'];

export function validateImageMetrics(metrics, { required = Object.keys(METRIC_LIMITS) } = {}) {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics) || !Array.isArray(required) || required.some((key) => !(key in METRIC_LIMITS))) return { ok: false, prototypeVersion: PROTOTYPE_VERSION, complete: false, missing: [...required], invalid: [], limitations: ['invalid metrics contract'] };
  const missing = [];
  const invalid = [];
  for (const [key, value] of Object.entries(metrics)) {
    const range = METRIC_LIMITS[key];
    if (!range || !validNumber(value) || value < range[0] || value > range[1]) invalid.push(key);
  }
  for (const key of required) if (!(key in metrics)) missing.push(key);
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, complete: missing.length === 0 && invalid.length === 0, missing, invalid, limitations: ['metrics use prototype normalized ranges; measured fields depend on analysis method'] };
}

export function recommendLook(metrics, thresholds = {}) {
  const validity = validateImageMetrics(metrics, { required: REQUIRED_RECOMMENDATION_METRICS });
  if (!validity.complete) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, actionable: false, recommendationId: null, params: null, reasons: ['必需指标缺失或无效，暂不生成可操作建议。'], confidence: 0, limitations: validity.limitations, validation: validity };
  const limits = {
    lowBrightness: thresholds.lowBrightness ?? 0.35,
    highBrightness: thresholds.highBrightness ?? 0.75,
    lowSaturation: thresholds.lowSaturation ?? 0.25,
    highContrast: thresholds.highContrast ?? 0.75,
  };
  if (Object.values(limits).some((value) => !validNumber(value))) return failure('INVALID_THRESHOLDS', 'Recommendation thresholds must be finite.');
  const reasons = [];
  const params = { brightness: 0, contrast: 1, saturation: 1, temperature: 0 };
  if (metrics.brightness < limits.lowBrightness) { params.brightness = Math.min(0.2, limits.lowBrightness - metrics.brightness); reasons.push('画面整体偏暗，可尝试小幅提升亮度。'); }
  if (metrics.brightness > limits.highBrightness) { params.brightness = -Math.min(0.2, metrics.brightness - limits.highBrightness); reasons.push('画面整体偏亮，可尝试小幅降低亮度。'); }
  if (metrics.saturation < limits.lowSaturation) { params.saturation = Math.min(1.25, 1 + limits.lowSaturation - metrics.saturation); reasons.push('色彩饱和度偏低，可尝试轻微增强。'); }
  if (validNumber(metrics.contrast) && metrics.contrast > limits.highContrast) { params.contrast = Math.max(0.8, 1 - (metrics.contrast - limits.highContrast) * 0.5); reasons.push('对比度偏高，可尝试轻微降低。'); }
  if (reasons.length === 0) reasons.push('当前指标处于演示阈值内，暂不建议调整。');
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, actionable: reasons.length > 1, recommendationId: reasons.length > 1 ? 'basic-look-adjustment' : 'no-change', params, reasons, confidence: 0.35, limitations: ['deterministic threshold demo only', 'not derived from decoding or visual understanding'] };
}

export function validateMusicDraft(draft) {
  if (!draft || typeof draft !== 'object') return failure('INVALID_INPUT', 'Music draft is required.');
  const { sourceInSec, sourceOutSec, timelineStartSec, loop = false, volume = 1, fadeInSec = 0, fadeOutSec = 0, originalAudioGain = 1 } = draft;
  if (![sourceInSec, sourceOutSec, timelineStartSec, volume, fadeInSec, fadeOutSec, originalAudioGain].every(validNumber)) return failure('INVALID_NUMBER', 'Music timing and gain values must be finite numbers.');
  const sourceDurationSec = sourceOutSec - sourceInSec;
  if (sourceInSec < 0 || sourceDurationSec <= 0 || timelineStartSec < 0 || fadeInSec < 0 || fadeOutSec < 0 || fadeInSec + fadeOutSec > sourceDurationSec || volume < 0 || volume > 1 || originalAudioGain < 0 || originalAudioGain > 1 || typeof loop !== 'boolean') return failure('OUT_OF_RANGE', 'Music trim, fade, loop, and gain values are outside prototype bounds.');
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, draft: { sourceInSec, sourceOutSec, timelineStartSec, loop, volume, fadeInSec, fadeOutSec, originalAudioGain }, sourceDurationSec, fadeUnits: 'seconds', gainRange: [0, 1], limitations: ['prototype semantics only; not a persisted audio-track schema'] };
}

export function musicGainAtTime(draft, elapsedSec) {
  const validated = validateMusicDraft(draft);
  if (!validated.ok) return validated;
  if (!validNumber(elapsedSec) || elapsedSec < 0) return failure('INVALID_TIME', 'Elapsed time must be finite and non-negative.');
  const { volume, fadeInSec, fadeOutSec } = validated.draft;
  const duration = validated.sourceDurationSec;
  if (elapsedSec > duration) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, gain: 0, complete: true };
  const inGain = fadeInSec === 0 ? 1 : Math.min(1, elapsedSec / fadeInSec);
  const remaining = duration - elapsedSec;
  const outGain = fadeOutSec === 0 ? 1 : Math.min(1, remaining / fadeOutSec);
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, gain: volume * Math.min(inGain, outGain), complete: elapsedSec >= duration };
}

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

export const groupPrototypeVersion = PROTOTYPE_VERSION;
