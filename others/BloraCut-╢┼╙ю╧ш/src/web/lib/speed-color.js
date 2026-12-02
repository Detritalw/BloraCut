// Browser-side mirror of the dyx speed/color parameter contract.
// The server remains authoritative; this module only exposes UI ranges and
// approximate preview helpers. Keep values in sync with core/speed-color.
export const SPEED_CONTROL = Object.freeze({ min: 0.25, max: 4, step: 0.05, default: 1 });

export const COLOR_CONTROLS = Object.freeze({
  brightness: Object.freeze({ label: '亮度', min: -1, max: 1, step: 0.01, default: 0 }),
  contrast: Object.freeze({ label: '对比度', min: -1, max: 1, step: 0.01, default: 0 }),
  saturation: Object.freeze({ label: '饱和度', min: -1, max: 1, step: 0.01, default: 0 }),
  temperature: Object.freeze({ label: '色温', min: -1, max: 1, step: 0.01, default: 0 }),
  sharpen: Object.freeze({ label: '轻锐化', min: 0, max: 1, step: 0.01, default: 0 }),
});

export const COLOR_KEYS = Object.freeze(Object.keys(COLOR_CONTROLS));
export const DEFAULT_COLOR = Object.freeze(Object.fromEntries(COLOR_KEYS.map((key) => [key, COLOR_CONTROLS[key].default])));
export const BASIC_COLOR_EFFECT_ID = 'basic-color';
export const BASIC_COLOR_EFFECT_TYPE = 'basicColor';

export function normalizeColorValues(input = {}) {
  const values = {};
  for (const key of COLOR_KEYS) {
    const control = COLOR_CONTROLS[key];
    const value = Number(input?.[key]);
    values[key] = Number.isFinite(value) ? Math.max(control.min, Math.min(control.max, value)) : control.default;
  }
  return values;
}

export function isNeutralColor(input) {
  const values = normalizeColorValues(input);
  return COLOR_KEYS.every((key) => values[key] === COLOR_CONTROLS[key].default);
}

export function isBasicColorEffect(effect) {
  return Boolean(effect) && typeof effect === 'object' && effect.effectId === BASIC_COLOR_EFFECT_ID && effect.type === BASIC_COLOR_EFFECT_TYPE;
}

export function readBasicColor(effects) {
  const effect = Array.isArray(effects) ? effects.find(isBasicColorEffect) : null;
  return normalizeColorValues(effect?.params);
}

export function basicColorToCssFilter(input) {
  const values = normalizeColorValues(input?.values ?? input);
  const brightness = Math.max(0, 1 + values.brightness);
  const contrast = Math.max(0, (1 + values.contrast) * (1 + values.sharpen * 0.08));
  const saturation = Math.max(0, 1 + values.saturation);
  const parts = [`brightness(${round(brightness, 3)})`, `contrast(${round(contrast, 3)})`, `saturate(${round(saturation, 3)})`];
  if (values.temperature > 0) parts.push(`sepia(${round(values.temperature * 0.35, 3)})`);
  if (values.temperature < 0) parts.push(`hue-rotate(${round(values.temperature * 25, 2)}deg)`);
  return parts.join(' ');
}

export function buildSpeedOperation(clipId, rate) {
  return { op: 'clip.speed.set', clipId, speed: { type: 'constant', rate: Number(rate) } };
}

export function buildColorOperation(clipId, input) {
  const values = normalizeColorValues(input);
  if (isNeutralColor(values)) return { op: 'effect.remove', clipId, effectId: BASIC_COLOR_EFFECT_ID };
  return {
    op: 'effect.set',
    clipId,
    effect: { effectId: BASIC_COLOR_EFFECT_ID, type: BASIC_COLOR_EFFECT_TYPE, params: values },
  };
}

function round(value, precision) {
  return Number(value.toFixed(precision));
}