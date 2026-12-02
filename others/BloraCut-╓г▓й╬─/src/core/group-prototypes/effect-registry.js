import { failure, validNumber } from './shared.js';
import { effectPrototypeCatalog } from './effect-catalog.js';

export const EFFECT_CATEGORIES = Object.freeze(['color', 'blur', 'stylize', 'distort', 'keying', 'light', 'utility', 'transition']);
export const PARAM_TYPES = Object.freeze(['number', 'boolean', 'enum', 'color', 'vec2']);
const COST_TIERS = new Set(['low', 'mid', 'high']);
const SUPPORT_LEVELS = new Set(['unsupported', 'prototype', 'supported']);
const COLOR_PATTERN = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

function validParamSchema(schema) {
  if (!schema || typeof schema !== 'object' || typeof schema.key !== 'string' || !schema.key) return false;
  if (!PARAM_TYPES.includes(schema.type) || typeof schema.title !== 'string') return false;
  if (typeof schema.animatable !== 'boolean' || (schema.animatable && schema.type !== 'number')) return false;
  if (schema.type === 'number') {
    const min = schema.min ?? -Infinity;
    const max = schema.max ?? Infinity;
    if (!validNumber(min) && min !== -Infinity) return false;
    if (!validNumber(max) && max !== Infinity) return false;
    if (min > max || !validParamValue(schema, schema.default)) return false;
  }
  if (schema.type === 'enum') {
    if (!Array.isArray(schema.options) || schema.options.length === 0) return false;
    if (!schema.options.every((option) => option && typeof option.value === 'string' && typeof option.label === 'string')) return false;
  }
  return validParamValue(schema, schema.default);
}

export function validParamValue(schema, value) {
  if (!schema) return false;
  if (schema.type === 'number') {
    if (!validNumber(value)) return false;
    return value >= (schema.min ?? -Infinity) && value <= (schema.max ?? Infinity);
  }
  if (schema.type === 'boolean') return typeof value === 'boolean';
  if (schema.type === 'enum') return Array.isArray(schema.options) && schema.options.some((option) => option.value === value);
  if (schema.type === 'color') return typeof value === 'string' && COLOR_PATTERN.test(value);
  if (schema.type === 'vec2') return Array.isArray(value) && value.length === 2 && value.every((item) => validNumber(item));
  return false;
}

export function cloneParamValue(value) {
  return Array.isArray(value) ? [...value] : value;
}

export function validateEffectDefinition(definition) {
  if (!definition || typeof definition !== 'object') return failure('INVALID_EFFECT_DEFINITION', 'Effect definition must be an object.');
  if (typeof definition.type !== 'string' || !/^[a-zA-Z][a-zA-Z0-9]*$/.test(definition.type)) return failure('INVALID_EFFECT_DEFINITION', 'Effect type must be a camelCase identifier.');
  if (!Number.isInteger(definition.version) || definition.version < 1) return failure('INVALID_EFFECT_DEFINITION', 'Effect version must be a positive integer.');
  if (typeof definition.title !== 'string' || !EFFECT_CATEGORIES.includes(definition.category)) return failure('INVALID_EFFECT_DEFINITION', 'Effect title/category is invalid.');
  if (![1, 2].includes(definition.inputCount) || !definition.cost || !COST_TIERS.has(definition.cost.tier)) return failure('INVALID_EFFECT_DEFINITION', 'Effect input count or cost tier is invalid.');
  if (!validNumber(definition.cost.baseMs1080p) || definition.cost.baseMs1080p < 0) return failure('INVALID_EFFECT_DEFINITION', 'Effect cost must be a finite non-negative number.');
  if (!definition.capabilities || !SUPPORT_LEVELS.has(definition.capabilities.preview) || !SUPPORT_LEVELS.has(definition.capabilities.export)) return failure('INVALID_EFFECT_DEFINITION', 'Effect capabilities must declare preview/export support.');
  if (!Array.isArray(definition.params) || definition.params.length === 0) return failure('INVALID_EFFECT_DEFINITION', 'Effect requires at least one parameter schema.');
  const keys = new Set();
  for (const schema of definition.params) {
    if (!validParamSchema(schema)) return failure('INVALID_EFFECT_DEFINITION', 'Effect parameter schema is invalid.', { parameter: schema?.key });
    if (keys.has(schema.key)) return failure('INVALID_EFFECT_DEFINITION', 'Effect parameter keys must be unique.', { parameter: schema.key });
    keys.add(schema.key);
  }
  return { ok: true, definition };
}

export function validateEffectRegistry(definitions) {
  if (!Array.isArray(definitions)) return failure('INVALID_EFFECT_REGISTRY', 'Effect registry must be an array.');
  const types = new Set();
  for (const definition of definitions) {
    const validation = validateEffectDefinition(definition);
    if (!validation.ok) return validation;
    if (types.has(definition.type)) return failure('INVALID_EFFECT_REGISTRY', 'Effect types must be unique.', { effectType: definition.type });
    types.add(definition.type);
  }
  return { ok: true, definitions };
}

const catalogValidation = validateEffectRegistry(effectPrototypeCatalog);
if (!catalogValidation.ok) throw new Error(`Invalid effect prototype registry: ${catalogValidation.error.code}`);
export const EFFECT_REGISTRY = deepFreeze(effectPrototypeCatalog);
const definitionsByType = new Map(EFFECT_REGISTRY.map((definition) => [definition.type, definition]));

export function getEffectDefinition(type) {
  return typeof type === 'string' ? definitionsByType.get(type) : undefined;
}

export function listEffectDefinitions() {
  return EFFECT_REGISTRY;
}