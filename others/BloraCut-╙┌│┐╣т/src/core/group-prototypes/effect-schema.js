import { PROTOTYPE_VERSION, failure, validNumber } from './shared.js';
import { EFFECT_KEYFRAME_SUPPORT, EFFECT_REGISTRY } from './effect-registry.js';

const KEY_PATTERN = /^[a-z][A-Za-z0-9]*$/;
const DEFINITION_FIELDS = new Set(['type', 'version', 'title', 'category', 'description', 'capabilities', 'deterministic', 'params', 'progressKey']);
const PARAM_FIELDS = new Set(['key', 'type', 'title', 'unit', 'min', 'max', 'step', 'default', 'animatable', 'options', 'description']);
const PARAM_TYPES = new Set(['number', 'boolean', 'enum']);
const CATEGORIES = new Set(['stylize', 'distort', 'mask', 'text', 'transition']);
const UNITS = new Set(['', '%', 'px', 's', '°', 'opaque']);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function invalidDefinition(message) {
  return failure('INVALID_EFFECT_DEFINITION', message);
}

function validateParam(param) {
  if (!param || typeof param !== 'object' || Array.isArray(param)) return failure('INVALID_EFFECT_PARAM', 'Effect params must be objects.');
  if (Object.keys(param).some((key) => !PARAM_FIELDS.has(key))) return failure('INVALID_EFFECT_PARAM', 'Effect param has an unsupported field.');
  if (typeof param.key !== 'string' || !KEY_PATTERN.test(param.key)) return failure('INVALID_EFFECT_PARAM', 'Param key must be camelCase and start with a letter.');
  if (!PARAM_TYPES.has(param.type)) return failure('INVALID_EFFECT_PARAM', 'Param type must be number, boolean or enum.');
  if (typeof param.title !== 'string' || !param.title) return failure('INVALID_EFFECT_PARAM', 'Param title is required.');
  if (typeof param.animatable !== 'boolean') return failure('INVALID_EFFECT_PARAM', 'Param animatable flag is required.');
  if (param.animatable && param.type !== 'number') return failure('INVALID_EFFECT_PARAM', 'Only number params can be animatable.');
  if (param.description !== undefined && typeof param.description !== 'string') return failure('INVALID_EFFECT_PARAM', 'Param description must be a string.');
  if (param.unit !== undefined && !UNITS.has(param.unit)) return failure('INVALID_EFFECT_PARAM', 'Param unit is not in the controlled unit list.');
  if (param.type === 'number') {
    if (!validNumber(param.min) || !validNumber(param.max) || param.min > param.max) return failure('INVALID_EFFECT_PARAM', 'Number params require finite min <= max.');
    if (!validNumber(param.default) || param.default < param.min || param.default > param.max) return failure('INVALID_EFFECT_PARAM', 'Number default must be finite and within min/max.');
    if (param.step !== undefined && (!validNumber(param.step) || param.step <= 0)) return failure('INVALID_EFFECT_PARAM', 'Number step must be finite and positive.');
  } else if (param.type === 'boolean') {
    if (typeof param.default !== 'boolean') return failure('INVALID_EFFECT_PARAM', 'Boolean default must be a boolean.');
    if (param.min !== undefined || param.max !== undefined || param.step !== undefined || param.options !== undefined) return failure('INVALID_EFFECT_PARAM', 'Boolean params cannot define numeric or enum bounds.');
  } else {
    if (!Array.isArray(param.options) || param.options.length === 0) return failure('INVALID_EFFECT_PARAM', 'Enum params require options.');
    if (param.options.some((option) => !isObject(option) || typeof option.value !== 'string' || typeof option.label !== 'string' || !option.value || !option.label)) return failure('INVALID_EFFECT_PARAM', 'Enum options require string value/label.');
    if (typeof param.default !== 'string' || !param.options.some((option) => option.value === param.default)) return failure('INVALID_EFFECT_PARAM', 'Enum default must match an option value.');
    if (param.min !== undefined || param.max !== undefined || param.step !== undefined) return failure('INVALID_EFFECT_PARAM', 'Enum params cannot define numeric bounds.');
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION };
}

export function validateEffectDefinition(definition) {
  if (!isObject(definition)) return invalidDefinition('Effect definition must be an object.');
  if (Object.keys(definition).some((key) => !DEFINITION_FIELDS.has(key))) return invalidDefinition('Effect definition has an unsupported field.');
  if (typeof definition.type !== 'string' || !KEY_PATTERN.test(definition.type)) return invalidDefinition('Effect type must be camelCase and start with a letter.');
  if (!Number.isInteger(definition.version) || definition.version < 1) return invalidDefinition('Effect version must be a positive integer.');
  if (typeof definition.title !== 'string' || !definition.title) return invalidDefinition('Effect title is required.');
  if (!CATEGORIES.has(definition.category)) return invalidDefinition('Effect category is not in the controlled list.');
  if (definition.description !== undefined && typeof definition.description !== 'string') return invalidDefinition('Effect description must be a string.');
  if (!isObject(definition.capabilities) || Object.keys(definition.capabilities).some((key) => !['preview', 'export'].includes(key))) return invalidDefinition('Effect capabilities must declare boolean preview/export support.');
  if (typeof definition.capabilities.preview !== 'boolean' || typeof definition.capabilities.export !== 'boolean') return invalidDefinition('Effect capabilities must declare boolean preview/export support.');
  if (definition.deterministic !== undefined && typeof definition.deterministic !== 'boolean') return invalidDefinition('Effect deterministic flag must be boolean.');
  if (!Array.isArray(definition.params) || definition.params.length === 0) return invalidDefinition('Effect params must be a non-empty array.');
  const keys = new Set();
  for (const param of definition.params) {
    const validation = validateParam(param);
    if (!validation.ok) return validation;
    if (keys.has(param.key)) return failure('DUPLICATE_EFFECT_PARAM', 'Effect param keys must be unique.');
    keys.add(param.key);
  }
  if (definition.category === 'transition') {
    if (typeof definition.progressKey !== 'string' || !keys.has(definition.progressKey)) return invalidDefinition('Transition effects must declare an existing progressKey.');
  } else if (definition.progressKey !== undefined) {
    return invalidDefinition('Only transition effects may declare progressKey.');
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION };
}

export function validateEffectRegistry(document = EFFECT_REGISTRY) {
  if (!isObject(document)) return failure('INVALID_EFFECT_REGISTRY', 'Effect registry must be an object.');
  if (document.schemaVersion !== 1) return failure('UNSUPPORTED_EFFECT_SCHEMA', 'Only effect schemaVersion 1 is supported.');
  if (!Array.isArray(document.effects) || document.effects.length === 0) return failure('INVALID_EFFECT_REGISTRY', 'Effect registry requires a non-empty effects array.');
  const types = new Set();
  for (const definition of document.effects) {
    const validation = validateEffectDefinition(definition);
    if (!validation.ok) return validation;
    if (types.has(definition.type)) return failure('DUPLICATE_EFFECT_TYPE', 'Effect types must be unique in the controlled registry.');
    types.add(definition.type);
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, schemaVersion: 1, count: document.effects.length, types: [...types] };
}

export function getEffectDefinition(type, registry = EFFECT_REGISTRY) {
  if (!registry || !Array.isArray(registry.effects)) return null;
  return registry.effects.find((definition) => definition.type === type) ?? null;
}

export function listEffectDefinitions(registry = EFFECT_REGISTRY) {
  const effects = registry && Array.isArray(registry.effects) ? registry.effects : EFFECT_REGISTRY.effects;
  return effects.map(({ type, version, title, category, capabilities, deterministic }) => ({
    type,
    version,
    title,
    category,
    capabilities: { ...capabilities },
    deterministic: Boolean(deterministic),
    keyframe: { timeUnit: EFFECT_KEYFRAME_SUPPORT.timeUnit, interpolation: [...EFFECT_KEYFRAME_SUPPORT.interpolation] },
  }));
}
