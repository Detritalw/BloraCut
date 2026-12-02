// Structured Effect adapter for analyzer recommendations.
// Types and legal parameter domains mirror the effects group CATALOG proposals
// (brightnessContrast/saturation/temperatureTint/sharpen); this module never
// emits FFmpeg commands, paths, shaders or arbitrary renderer instructions.

export const EFFECT_REGISTRY_VERSION = 1;

export const EFFECT_DEFINITIONS = Object.freeze({
  brightnessContrast: Object.freeze({
    title: '亮度对比',
    params: Object.freeze({
      brightness: Object.freeze({ min: -1, max: 1, default: 0 }),
      contrast: Object.freeze({ min: -1, max: 1, default: 0 }),
      pivot: Object.freeze({ min: 0, max: 1, default: 0.5 }),
    }),
  }),
  saturation: Object.freeze({
    title: '饱和度',
    params: Object.freeze({
      amount: Object.freeze({ min: -1, max: 1, default: 0 }),
      vibrance: Object.freeze({ min: -1, max: 1, default: 0 }),
    }),
  }),
  temperatureTint: Object.freeze({
    title: '色温色调',
    params: Object.freeze({
      temperature: Object.freeze({ min: -1, max: 1, default: 0 }),
      tint: Object.freeze({ min: -1, max: 1, default: 0 }),
    }),
  }),
  sharpen: Object.freeze({
    title: '锐化',
    params: Object.freeze({
      amount: Object.freeze({ min: 0, max: 3, default: 0.5 }),
      radius: Object.freeze({ min: 0.5, max: 5, default: 1 }),
    }),
  }),
});

export const EFFECT_TYPES = Object.freeze(Object.keys(EFFECT_DEFINITIONS));

export function isRegisteredEffectType(type) {
  return typeof type === 'string' && Object.hasOwn(EFFECT_DEFINITIONS, type);
}

export function clampEffectParams(type, input = {}) {
  const definition = EFFECT_DEFINITIONS[type];
  if (!definition || !input || typeof input !== 'object' || Array.isArray(input)) return null;
  const params = {};
  const adjusted = [];
  for (const [key, spec] of Object.entries(definition.params)) {
    const raw = input[key] ?? spec.default;
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      params[key] = spec.default;
      adjusted.push({ key, reason: 'non-finite-default' });
      continue;
    }
    const value = Math.max(spec.min, Math.min(spec.max, raw));
    params[key] = value;
    if (value !== raw) adjusted.push({ key, reason: 'clamped' });
  }
  return { type, params, adjusted };
}

export function createStructuredEffect(type, params) {
  const result = clampEffectParams(type, params);
  if (!result) throw new TypeError(`unsupported effect type: ${type}`);
  return { effectId: `eff_${type}`, type, params: result.params, keyframes: [] };
}

export function isStructuredEffect(effect) {
  if (!effect || typeof effect !== 'object' || Array.isArray(effect)) return false;
  if (typeof effect.effectId !== 'string' || !effect.effectId || !isRegisteredEffectType(effect.type)) return false;
  if (!effect.params || typeof effect.params !== 'object' || Array.isArray(effect.params)) return false;
  const definition = EFFECT_DEFINITIONS[effect.type];
  const keys = Object.keys(effect.params);
  if (keys.some((key) => !Object.hasOwn(definition.params, key))) return false;
  return Object.entries(effect.params).every(([key, value]) => {
    const spec = definition.params[key];
    return typeof value === 'number' && Number.isFinite(value) && value >= spec.min && value <= spec.max;
  });
}

export function effectContract() {
  return {
    registryVersion: EFFECT_REGISTRY_VERSION,
    effects: Object.fromEntries(EFFECT_TYPES.map((type) => [type, EFFECT_DEFINITIONS[type]])),
  };
}