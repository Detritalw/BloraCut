import { PROTOTYPE_VERSION, failure, validNumber } from './shared.js';
import { EFFECT_REGISTRY } from './effect-registry.js';
import { getEffectDefinition } from './effect-schema.js';
import { evaluateKeyframes, validateKeyframes } from './keyframes.js';

const INSTANCE_FIELDS = new Set(['effectId', 'type', 'version', 'enabled', 'params', 'label']);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const withinRange = (param, value) => param.type !== 'number' || (value >= param.min && value <= param.max);

function normalizeStatic(param, value) {
  if (param.type === 'number') {
    if (!validNumber(value)) return failure('INVALID_PARAM_VALUE', `Param ${param.key} must be a finite number.`);
    if (!withinRange(param, value)) return failure('PARAM_OUT_OF_RANGE', `Param ${param.key} must be within [${param.min}, ${param.max}].`);
    return { ok: true, value };
  }
  if (param.type === 'boolean') {
    if (typeof value !== 'boolean') return failure('INVALID_PARAM_VALUE', `Param ${param.key} must be a boolean.`);
    return { ok: true, value };
  }
  if (typeof value !== 'string' || !param.options.some((option) => option.value === value)) return failure('INVALID_PARAM_VALUE', `Param ${param.key} must be one of the declared enum values.`);
  return { ok: true, value };
}

function normalizeParam(param, value) {
  if (isObject(value) && Array.isArray(value.keyframes)) {
    if (!param.animatable) return failure('NON_ANIMATABLE_PARAM', `Param ${param.key} does not accept keyframes.`);
    if (!validNumber(value.value) || !withinRange(param, value.value)) return failure('PARAM_OUT_OF_RANGE', `Param ${param.key} static value is outside its declared range.`);
    if (value.keyframes.length === 0) return { ok: true, value: { value: value.value, keyframes: [] } };
    const validation = validateKeyframes(value.keyframes, { valueMin: param.min, valueMax: param.max });
    if (!validation.ok) return { ...validation, param: param.key };
    return { ok: true, value: { value: value.value, keyframes: validation.frames } };
  }
  const staticValue = normalizeStatic(param, value);
  if (!staticValue.ok) return { ...staticValue, param: param.key };
  return { ok: true, value: staticValue.value };
}

export function normalizeEffectInstance(instance, { registry = EFFECT_REGISTRY } = {}) {
  if (!isObject(instance)) return failure('INVALID_EFFECT_INSTANCE', 'Effect instance must be an object.');
  if (Object.keys(instance).some((key) => !INSTANCE_FIELDS.has(key))) return failure('UNKNOWN_EFFECT_FIELD', 'Effect instance has an unsupported field.');
  const definition = getEffectDefinition(instance.type, registry);
  if (!definition) return failure('UNKNOWN_EFFECT', 'Effect type is not in the controlled registry.');
  if (instance.version !== undefined && instance.version !== definition.version) return failure('EFFECT_VERSION_MISMATCH', 'Effect instance version does not match the controlled definition.');
  if (instance.enabled !== undefined && typeof instance.enabled !== 'boolean') return failure('INVALID_EFFECT_INSTANCE', 'Effect enabled flag must be boolean.');
  if (instance.effectId !== undefined && (typeof instance.effectId !== 'string' || !instance.effectId)) return failure('INVALID_EFFECT_INSTANCE', 'Effect instance id must be a non-empty string.');
  if (instance.label !== undefined && typeof instance.label !== 'string') return failure('INVALID_EFFECT_INSTANCE', 'Effect label must be a string.');
  const rawParams = instance.params ?? {};
  if (!isObject(rawParams)) return failure('INVALID_EFFECT_PARAMS', 'Effect params must be an object.');
  const declared = new Set(definition.params.map((param) => param.key));
  for (const key of Object.keys(rawParams)) if (!declared.has(key)) return failure('UNKNOWN_EFFECT_PARAM', `Effect param ${key} is not declared by the registry.`);
  const params = {};
  for (const param of definition.params) {
    const raw = Object.hasOwn(rawParams, param.key) ? rawParams[param.key] : param.default;
    const normalized = normalizeParam(param, raw);
    if (!normalized.ok) return normalized;
    params[param.key] = normalized.value;
  }
  return {
    ok: true,
    prototypeVersion: PROTOTYPE_VERSION,
    effect: {
      effectId: instance.effectId ?? null,
      type: definition.type,
      version: definition.version,
      enabled: instance.enabled ?? true,
      params,
      ...(instance.label === undefined ? {} : { label: instance.label }),
    },
  };
}

export function evaluateEffectInstance(instance, time, { registry = EFFECT_REGISTRY } = {}) {
  const normalized = normalizeEffectInstance(instance, { registry });
  if (!normalized.ok) return normalized;
  if (!validNumber(time)) return failure('INVALID_EVALUATION_TIME', 'Evaluation time must be finite.');
  const effect = normalized.effect;
  const definition = getEffectDefinition(effect.type, registry);
  const capabilities = { ...definition.capabilities };
  if (!effect.enabled) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, time, effectId: effect.effectId, type: effect.type, enabled: false, skipped: 'DISABLED', params: {}, capabilities };
  const params = {};
  for (const [key, value] of Object.entries(effect.params)) {
    if (isObject(value) && Array.isArray(value.keyframes) && value.keyframes.length > 0) {
      const evaluated = evaluateKeyframes(value.keyframes, time);
      if (!evaluated.ok) return { ...evaluated, param: key };
      params[key] = evaluated.value;
    } else {
      params[key] = isObject(value) ? value.value : value;
    }
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, time, effectId: effect.effectId, type: effect.type, enabled: true, params, capabilities };
}

export function resolveEffectCapabilities(instances, target = 'preview', { registry = EFFECT_REGISTRY } = {}) {
  if (!['preview', 'export'].includes(target)) return failure('INVALID_CAPABILITY_TARGET', 'Capability target must be preview or export.');
  if (!Array.isArray(instances)) return failure('INVALID_EFFECT_STACK', 'Effect stack must be an array.');
  const supported = [];
  const degraded = [];
  for (let index = 0; index < instances.length; index += 1) {
    const normalized = normalizeEffectInstance(instances[index], { registry });
    if (!normalized.ok) return { ...normalized, index };
    const effect = normalized.effect;
    const definition = getEffectDefinition(effect.type, registry);
    const effectId = effect.effectId ?? `fx_${index}`;
    if (!effect.enabled) degraded.push({ effectId, type: effect.type, reason: 'DISABLED' });
    else if (definition.capabilities[target]) supported.push({ effectId, type: effect.type });
    else degraded.push({ effectId, type: effect.type, reason: 'UNSUPPORTED_CAPABILITY' });
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, target, supported, degraded };
}

export function evaluateEffectStack(instances, time, { registry = EFFECT_REGISTRY, target } = {}) {
  if (!Array.isArray(instances)) return failure('INVALID_EFFECT_STACK', 'Effect stack must be an array.');
  if (target !== undefined && !['preview', 'export'].includes(target)) return failure('INVALID_CAPABILITY_TARGET', 'Capability target must be preview or export.');
  const effects = [];
  for (let index = 0; index < instances.length; index += 1) {
    const evaluated = evaluateEffectInstance(instances[index], time, { registry });
    if (!evaluated.ok) return { ...evaluated, index };
    effects.push({ ...evaluated, effectId: evaluated.effectId ?? `fx_${index}`, order: index });
  }
  const result = { ok: true, prototypeVersion: PROTOTYPE_VERSION, time, effects };
  if (target !== undefined) {
    const capabilities = resolveEffectCapabilities(instances, target, { registry });
    if (!capabilities.ok) return capabilities;
    result.capabilities = capabilities;
  }
  return result;
}
