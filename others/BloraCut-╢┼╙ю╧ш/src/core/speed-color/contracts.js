// Shared policy for the dyx base speed/color module.
// This is a module contract, not the frozen shared Project/Effect schema.
export const CONTRACT_VERSION = 1;
export const PROTOTYPE_VERSION = 1;

export const SPEED_POLICY = Object.freeze({
  minRate: 0.25,
  maxRate: 4,
  defaultRate: 1,
  minAtempoFactor: 0.5,
  maxAtempoFactor: 2,
  precision: 6,
});

export const BASIC_COLOR_EFFECT_ID = 'basic-color';
export const BASIC_COLOR_EFFECT_TYPE = 'basicColor';

export const BASIC_COLOR_PARAMETERS = Object.freeze({
  brightness: Object.freeze({ min: -1, max: 1, default: 0, step: 0.01, unit: 'normalized', description: '亮度，0 为中性' }),
  contrast: Object.freeze({ min: -1, max: 1, default: 0, step: 0.01, unit: 'normalized', description: '对比度，0 为中性' }),
  saturation: Object.freeze({ min: -1, max: 1, default: 0, step: 0.01, unit: 'normalized', description: '饱和度，0 为中性' }),
  temperature: Object.freeze({ min: -1, max: 1, default: 0, step: 0.01, unit: 'normalized', description: '色温，负值偏冷、正值偏暖' }),
  sharpen: Object.freeze({ min: 0, max: 1, default: 0, step: 0.01, unit: 'normalized', description: '轻锐化，0 为关闭' }),
});

export const BASIC_COLOR_KEYS = Object.freeze(Object.keys(BASIC_COLOR_PARAMETERS));
export const BASIC_COLOR_RANGES = Object.freeze(Object.fromEntries(BASIC_COLOR_KEYS.map((key) => {
  const { min, max, default: defaultValue } = BASIC_COLOR_PARAMETERS[key];
  return [key, Object.freeze({ min, max, default: defaultValue })];
})));

export function validNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

export function success(payload = {}) {
  return { ok: true, schemaVersion: CONTRACT_VERSION, prototypeVersion: PROTOTYPE_VERSION, ...payload };
}

export function failure(code, message) {
  return { ok: false, schemaVersion: CONTRACT_VERSION, prototypeVersion: PROTOTYPE_VERSION, error: { code, message } };
}

export function roundNumber(value, precision = SPEED_POLICY.precision) {
  if (!validNumber(value)) return value;
  const rounded = Number(value.toFixed(precision));
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function isValidSpeedRate(rate, policy = SPEED_POLICY) {
  return validNumber(rate) && rate >= policy.minRate && rate <= policy.maxRate;
}

export function isNeutralBasicColor(values) {
  return BASIC_COLOR_KEYS.every((key) => values?.[key] === BASIC_COLOR_PARAMETERS[key].default);
}