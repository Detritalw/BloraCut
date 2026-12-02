import { PROTOTYPE_VERSION, failure, validNumber } from './shared.js';
import { getEffectDefinition, validParamValue, cloneParamValue } from './effect-registry.js';
import { validateKeyframes, evaluateKeyframes } from './keyframes.js';

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function invalid(code, message, context = {}) {
  return { ...failure(code, message), ...context };
}

function schemaMap(definition) {
  return new Map(definition.params.map((schema) => [schema.key, schema]));
}

function normalizeParams(definition, params, { clamp }) {
  if (params === undefined) params = {};
  if (!plainObject(params)) return invalid('INVALID_EFFECT_PARAM', 'Effect params must be an object.');
  const schemas = schemaMap(definition);
  for (const key of Object.keys(params)) {
    if (!schemas.has(key)) return invalid('UNKNOWN_EFFECT_PARAM', 'Effect param is not declared by the registry.', { parameter: key });
  }
  const values = {};
  for (const schema of definition.params) {
    if (!(schema.key in params)) { values[schema.key] = cloneParamValue(schema.default); continue; }
    let value = params[schema.key];
    if (schema.type === 'number') {
      if (!validNumber(value)) return invalid('INVALID_EFFECT_PARAM', 'Numeric effect params must be finite.', { parameter: schema.key });
      const min = schema.min ?? -Infinity;
      const max = schema.max ?? Infinity;
      if (value < min || value > max) {
        if (!clamp) return invalid('INVALID_EFFECT_PARAM', 'Effect param is outside its declared range.', { parameter: schema.key });
        value = Math.min(max, Math.max(min, value));
      }
    } else if (!validParamValue(schema, value)) {
      return invalid('INVALID_EFFECT_PARAM', 'Effect param does not match its declared schema.', { parameter: schema.key });
    }
    values[schema.key] = cloneParamValue(value);
  }
  return { ok: true, values };
}

function normalizeKeyframes(definition, keyframes, { clamp }) {
  if (keyframes === undefined) return { ok: true, keyframes: {} };
  if (!plainObject(keyframes)) return invalid('INVALID_EFFECT_KEYFRAMES', 'Effect keyframes must be an object keyed by param.');
  const schemas = schemaMap(definition);
  const normalized = {};
  for (const [key, frames] of Object.entries(keyframes)) {
    const schema = schemas.get(key);
    if (!schema) return invalid('UNKNOWN_EFFECT_PARAM', 'Keyframe param is not declared by the registry.', { parameter: key });
    if (!schema.animatable || schema.type !== 'number') return invalid('NON_ANIMATABLE_PARAM', 'Only declared numeric params may be animated.', { parameter: key });
    const min = schema.min ?? -Infinity;
    const max = schema.max ?? Infinity;
    const candidate = clamp && Array.isArray(frames)
      ? frames.map((frame) => (frame && validNumber(frame.value) ? { ...frame, value: Math.min(max, Math.max(min, frame.value)) } : frame))
      : frames;
    const validation = validateKeyframes(candidate, { valueMin: min, valueMax: max });
    if (!validation.ok) return { ...validation, parameter: key };
    normalized[key] = validation.frames;
  }
  return { ok: true, keyframes: normalized };
}

function normalizeEffect(instance, { clamp }) {
  if (!plainObject(instance)) return invalid('INVALID_EFFECT_INSTANCE', 'Effect instance must be an object.');
  if (typeof instance.effectId !== 'string' || !instance.effectId.trim()) return invalid('MISSING_EFFECT_ID', 'Effect instance requires a stable effectId.');
  const definition = getEffectDefinition(instance.type);
  if (!definition) return invalid('UNKNOWN_EFFECT_TYPE', 'Effect type is not registered.', { effectType: instance.type });
  const version = instance.version ?? definition.version;
  if (!Number.isInteger(version) || version < 1 || version > definition.version) return invalid('UNSUPPORTED_EFFECT_VERSION', 'Effect instance version is not supported.', { effectType: definition.type });
  if (instance.enabled !== undefined && typeof instance.enabled !== 'boolean') return invalid('INVALID_EFFECT_INSTANCE', 'Effect enabled flag must be boolean.', { effectId: instance.effectId });
  if (instance.quality !== undefined && !['preview', 'high'].includes(instance.quality)) return invalid('INVALID_EFFECT_INSTANCE', 'Effect quality must be preview or high.', { effectId: instance.effectId });
  if (instance.label !== undefined && typeof instance.label !== 'string') return invalid('INVALID_EFFECT_INSTANCE', 'Effect label must be a string.', { effectId: instance.effectId });
  if (instance.inputs !== undefined && (!plainObject(instance.inputs) || Object.values(instance.inputs).some((value) => typeof value !== 'string'))) {
    return invalid('INVALID_EFFECT_INSTANCE', 'Effect inputs must map resource keys to string ids.', { effectId: instance.effectId });
  }
  const params = normalizeParams(definition, instance.params, { clamp });
  if (!params.ok) return params;
  const keyframes = normalizeKeyframes(definition, instance.keyframes, { clamp });
  if (!keyframes.ok) return keyframes;
  const normalized = { effectId: instance.effectId, type: definition.type, version, enabled: instance.enabled ?? true, params: params.values, keyframes: keyframes.keyframes };
  if (instance.quality !== undefined) normalized.quality = instance.quality;
  if (instance.label !== undefined) normalized.label = instance.label;
  if (instance.inputs !== undefined) normalized.inputs = { ...instance.inputs };
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, instance: normalized };
}

export function validateEffectInstance(instance) {
  return normalizeEffect(instance, { clamp: false });
}

export function normalizeEffectInstance(instance) {
  return normalizeEffect(instance, { clamp: true });
}

export function evaluateEffectParams(instance, time, { clamp = true } = {}) {
  const normalized = normalizeEffect(instance, { clamp });
  if (!normalized.ok) return normalized;
  if (!validNumber(time)) return invalid('INVALID_EVALUATION', 'Effect evaluation time must be finite.');
  const effect = normalized.instance;
  const definition = getEffectDefinition(effect.type);
  const values = {};
  const animated = [];
  for (const schema of definition.params) {
    const frames = effect.keyframes[schema.key];
    if (schema.animatable && frames) {
      const evaluated = evaluateKeyframes(frames, time, { valueMin: schema.min ?? -Infinity, valueMax: schema.max ?? Infinity });
      if (!evaluated.ok) return { ...evaluated, parameter: schema.key };
      values[schema.key] = evaluated.value;
      animated.push(schema.key);
    } else {
      values[schema.key] = effect.params[schema.key];
    }
  }
  return {
    ok: true,
    prototypeVersion: PROTOTYPE_VERSION,
    effectId: effect.effectId,
    type: effect.type,
    time,
    timeUnit: 'opaque numeric prototype unit',
    values,
    animated,
    capabilities: { ...definition.capabilities },
    cost: { ...definition.cost },
  };
}

export function evaluateEffectStack(instances, time, { clamp = true } = {}) {
  if (!Array.isArray(instances)) return failure('INVALID_EFFECT_STACK', 'Effect stack must be an array.');
  const seen = new Set();
  const results = [];
  for (const [index, instance] of instances.entries()) {
    const evaluated = evaluateEffectParams(instance, time, { clamp });
    if (!evaluated.ok) return { ...failure('INVALID_EFFECT_STACK', 'Effect stack contains an invalid instance.'), index, cause: evaluated };
    if (seen.has(evaluated.effectId)) return { ...failure('DUPLICATE_EFFECT_ID', 'Effect ids must be unique within a stack.'), index, effectId: evaluated.effectId };
    seen.add(evaluated.effectId);
    results.push(evaluated);
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, time, timeUnit: 'opaque numeric prototype unit', results };
}

export function migrateEffectInstance(instance) {
  if (!plainObject(instance)) return invalid('INVALID_EFFECT_INSTANCE', 'Effect instance must be an object.');
  const version = instance.version ?? 0;
  if (version === 0) {
    const migrated = { ...instance, effectId: instance.effectId ?? instance.id, version: 1 };
    delete migrated.id;
    const normalized = normalizeEffect(migrated, { clamp: false });
    if (!normalized.ok) return normalized;
    return { ok: true, prototypeVersion: PROTOTYPE_VERSION, migrated: true, fromVersion: 0, toVersion: 1, instance: normalized.instance };
  }
  if (version !== 1) return invalid('UNSUPPORTED_EFFECT_VERSION', 'Only effect instance schemaVersion 0 and 1 are supported.', { version });
  const normalized = normalizeEffect(instance, { clamp: false });
  if (!normalized.ok) return normalized;
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, migrated: false, fromVersion: 1, toVersion: 1, instance: normalized.instance };
}