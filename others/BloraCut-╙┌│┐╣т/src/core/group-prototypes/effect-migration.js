import { PROTOTYPE_VERSION, failure } from './shared.js';
import { EFFECT_REGISTRY } from './effect-registry.js';
import { getEffectDefinition } from './effect-schema.js';
import { normalizeEffectInstance } from './effects.js';

const LEGACY_FIELDS = new Set(['effectId', 'type', 'version', 'enabled', 'params', 'label']);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function migrateParams(params) {
  if (!isObject(params)) return params;
  const migrated = {};
  for (const [key, value] of Object.entries(params)) {
    if (isObject(value) && Array.isArray(value.keyframes)) {
      migrated[key] = {
        value: value.value,
        keyframes: value.keyframes.map((frame) => ({
          time: frame.time ?? frame.frame, value: frame.value, ...(frame.easing === undefined ? {} : { easing: frame.easing }),
        })),
      };
    } else {
      migrated[key] = value;
    }
  }
  return migrated;
}

function migrateInstance(source, index, legacy, registry) {
  const definition = getEffectDefinition(source.type, registry);
  if (!definition) return { ...failure('UNKNOWN_EFFECT', 'Effect type is not in the controlled registry.'), index };
  if (legacy) {
    if (Object.keys(source).some((key) => !LEGACY_FIELDS.has(key))) return { ...failure('UNKNOWN_EFFECT_FIELD', 'Legacy effect has an unsupported field.'), index };
    return {
      effectId: source.effectId ?? `fx_${index}`,
      type: source.type,
      version: definition.version,
      enabled: source.enabled ?? true,
      params: migrateParams(source.params ?? {}),
      ...(source.label === undefined ? {} : { label: source.label }),
    };
  }
  if (Object.keys(source).some((key) => !LEGACY_FIELDS.has(key))) return { ...failure('UNKNOWN_EFFECT_FIELD', 'Effect instance has an unsupported field.'), index };
  return {
    effectId: source.effectId ?? `fx_${index}`,
    type: source.type,
    version: source.version,
    enabled: source.enabled,
    params: source.params,
    ...(source.label === undefined ? {} : { label: source.label }),
  };
}

export function migrateEffectsDocument(document, { registry = EFFECT_REGISTRY } = {}) {
  if (!isObject(document)) return failure('INVALID_EFFECT_SCHEMA', 'Effects document must be an object.');
  const schemaVersion = document.schemaVersion ?? 0;
  if (!Number.isInteger(schemaVersion) || schemaVersion < 0) return failure('INVALID_EFFECT_SCHEMA', 'schemaVersion must be a non-negative integer.');
  if (schemaVersion > 1) return failure('UNSUPPORTED_EFFECT_SCHEMA', 'Only effect schemaVersion 0 and 1 are supported.');
  if (!Array.isArray(document.effects)) return failure('INVALID_EFFECT_SCHEMA', 'Effects document requires an effects array.');
  const legacy = schemaVersion === 0;
  const effects = [];
  for (let index = 0; index < document.effects.length; index += 1) {
    const source = document.effects[index];
    if (!isObject(source)) return { ...failure('INVALID_EFFECT_SCHEMA', 'Each effect must be an object.'), index };
    const instance = migrateInstance(source, index, legacy, registry);
    if (!instance || instance.ok === false) return instance;
    const normalized = normalizeEffectInstance(instance, { registry });
    if (!normalized.ok) return { ...normalized, index };
    effects.push(normalized.effect);
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, schemaVersion: 1, migrated: legacy, applied: legacy ? [0] : [], effects };
}
