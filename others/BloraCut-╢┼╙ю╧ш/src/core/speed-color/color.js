import {
  BASIC_COLOR_EFFECT_ID, BASIC_COLOR_EFFECT_TYPE, BASIC_COLOR_KEYS, BASIC_COLOR_PARAMETERS,
  failure, isNeutralBasicColor, isNonEmptyString, isPlainObject, roundNumber, success, validNumber,
} from './contracts.js';

export function normalizeBasicColor(input, { mode = 'reject' } = {}) {
  if (!isPlainObject(input)) return failure('INVALID_COLOR_INPUT', 'Color input must be a plain object.');
  if (!['reject', 'clamp'].includes(mode)) return failure('INVALID_MODE', 'Mode must be reject or clamp.');
  const unknown = Object.keys(input).filter((key) => !BASIC_COLOR_KEYS.includes(key));
  if (unknown.length) return failure('UNKNOWN_COLOR_PARAMETER', `Unknown color parameter: ${unknown.join(', ')}.`);
  const values = {};
  const adjusted = [];
  for (const key of BASIC_COLOR_KEYS) {
    const range = BASIC_COLOR_PARAMETERS[key];
    const value = input[key] ?? range.default;
    if (!validNumber(value)) return failure('INVALID_COLOR_PARAMETER', `${key} must be a finite number.`);
    if (value < range.min || value > range.max) {
      if (mode === 'reject') return failure('COLOR_OUT_OF_RANGE', `${key} is outside the allowed range.`);
      values[key] = roundNumber(Math.max(range.min, Math.min(range.max, value)));
      if (values[key] !== roundNumber(value)) adjusted.push(key);
    } else {
      values[key] = roundNumber(value);
    }
  }
  return success({ values, adjusted, units: 'normalized' });
}

export function createBasicColorEffect(input, options = {}) {
  const normalized = normalizeBasicColor(input, options);
  if (!normalized.ok) return normalized;
  if (isNeutralBasicColor(normalized.values)) return success({ effect: null, neutral: true, values: normalized.values });
  return success({
    effect: {
      effectId: BASIC_COLOR_EFFECT_ID,
      type: BASIC_COLOR_EFFECT_TYPE,
      params: normalized.values,
    },
    neutral: false,
    values: normalized.values,
  });
}

export function isBasicColorEffect(effect) {
  return isPlainObject(effect) && effect.effectId === BASIC_COLOR_EFFECT_ID && effect.type === BASIC_COLOR_EFFECT_TYPE;
}

export function validateBasicColorEffect(effect) {
  if (!isBasicColorEffect(effect)) return failure('INVALID_EFFECT', 'Only the basicColor effect is supported.');
  if (Object.keys(effect).some((key) => !['effectId', 'type', 'params'].includes(key))) {
    return failure('INVALID_EFFECT', 'basicColor does not accept extra fields or keyframes.');
  }
  const normalized = normalizeBasicColor(effect.params);
  if (!normalized.ok) return normalized;
  return success({
    effect: { effectId: BASIC_COLOR_EFFECT_ID, type: BASIC_COLOR_EFFECT_TYPE, params: normalized.values },
    values: normalized.values,
    neutral: isNeutralBasicColor(normalized.values),
  });
}

export function effectsToBasicColor(effects) {
  const fallback = normalizeBasicColor({});
  if (!Array.isArray(effects)) return fallback.values;
  const effect = effects.find((item) => isBasicColorEffect(item));
  if (!effect) return fallback.values;
  const normalized = normalizeBasicColor(effect.params, { mode: 'clamp' });
  return normalized.ok ? normalized.values : fallback.values;
}

export function basicColorToCssFilter(input) {
  const normalized = isPlainObject(input) && 'values' in input ? input : normalizeBasicColor(input);
  if (!normalized.ok) return '';
  const { brightness, contrast, saturation, temperature, sharpen } = normalized.values;
  const brightnessFactor = Math.max(0, 1 + brightness);
  const contrastFactor = Math.max(0, (1 + contrast) * (1 + sharpen * 0.08));
  const saturationFactor = Math.max(0, 1 + saturation);
  const parts = [`brightness(${roundNumber(brightnessFactor, 3)})`, `contrast(${roundNumber(contrastFactor, 3)})`, `saturate(${roundNumber(saturationFactor, 3)})`];
  if (temperature > 0) parts.push(`sepia(${roundNumber(temperature * 0.35, 3)})`);
  if (temperature < 0) parts.push(`hue-rotate(${roundNumber(temperature * 25, 2)}deg)`);
  return parts.join(' ');
}

export function buildBasicColorOperation({ clipId, values, params, mode = 'reject' } = {}) {
  if (!isNonEmptyString(clipId)) return failure('INVALID_CLIP_ID', 'clipId must be a non-empty string.');
  const created = createBasicColorEffect(values ?? params ?? {}, { mode });
  if (!created.ok) return created;
  if (created.neutral) {
    return success({ operation: { op: 'effect.remove', clipId, effectId: BASIC_COLOR_EFFECT_ID }, effect: null, neutral: true });
  }
  return success({ operation: { op: 'effect.set', clipId, effect: created.effect }, effect: created.effect, neutral: false });
}