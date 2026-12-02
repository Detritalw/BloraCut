import test from 'node:test';
import assert from 'node:assert/strict';
import { EFFECT_REGISTRY } from '../src/core/group-prototypes/effect-registry.js';
import { listEffectDefinitions, validateEffectRegistry } from '../src/core/group-prototypes/effect-schema.js';
import { evaluateEffectInstance, evaluateEffectStack, normalizeEffectInstance, resolveEffectCapabilities } from '../src/core/group-prototypes/effects.js';
import { migrateEffectsDocument } from '../src/core/group-prototypes/effect-migration.js';

test('controlled effect registry exposes capability-aware descriptors', () => {
  const validation = validateEffectRegistry(EFFECT_REGISTRY);
  assert.equal(validation.ok, true);
  assert.equal(validation.count, EFFECT_REGISTRY.effects.length);
  const definitions = listEffectDefinitions();
  assert.equal(definitions.some((definition) => definition.type === 'crossDissolve'), true);
  assert.deepEqual(definitions.find((definition) => definition.type === 'vignette').capabilities, { preview: true, export: false });
  assert.deepEqual(definitions[0].keyframe.interpolation, ['linear', 'hold', 'cubicBezier']);
  assert.equal(definitions.find((definition) => definition.type === 'textFade').category, 'text');
});

test('registry validation rejects duplicate types, bad defaults, and uncontrolled fields', () => {
  const duplicate = { schemaVersion: 1, effects: [EFFECT_REGISTRY.effects[0], EFFECT_REGISTRY.effects[0]] };
  assert.equal(validateEffectRegistry(duplicate).error.code, 'DUPLICATE_EFFECT_TYPE');
  const invalidDefault = structuredClone(EFFECT_REGISTRY);
  invalidDefault.effects[0].params[0].default = 99;
  assert.equal(validateEffectRegistry(invalidDefault).error.code, 'INVALID_EFFECT_PARAM');
  const uncontrolled = structuredClone(EFFECT_REGISTRY);
  uncontrolled.effects[0].shader = 'arbitrary-glsl';
  assert.equal(validateEffectRegistry(uncontrolled).error.code, 'INVALID_EFFECT_DEFINITION');
  const transition = structuredClone(EFFECT_REGISTRY);
  delete transition.effects.find((definition) => definition.type === 'crossDissolve').progressKey;
  assert.equal(validateEffectRegistry(transition).error.code, 'INVALID_EFFECT_DEFINITION');
  assert.equal(validateEffectRegistry({ schemaVersion: 2, effects: [] }).error.code, 'UNSUPPORTED_EFFECT_SCHEMA');
});

test('effect instances fill defaults and reject uncontrolled params or ranges', () => {
  const normalized = normalizeEffectInstance({ effectId: 'fx_a', type: 'vignette', params: { amount: 0.2 } });
  assert.equal(normalized.ok, true);
  assert.equal(normalized.effect.params.amount, 0.2);
  assert.equal(normalized.effect.params.softness, 0.5);
  assert.equal(normalizeEffectInstance({ type: 'unknown' }).error.code, 'UNKNOWN_EFFECT');
  assert.equal(normalizeEffectInstance({ type: 'vignette', params: { glow: 1 } }).error.code, 'UNKNOWN_EFFECT_PARAM');
  assert.equal(normalizeEffectInstance({ type: 'vignette', params: { amount: 2 } }).error.code, 'PARAM_OUT_OF_RANGE');
  assert.equal(normalizeEffectInstance({ type: 'vignette', params: { amount: NaN } }).error.code, 'INVALID_PARAM_VALUE');
  assert.equal(normalizeEffectInstance({ type: 'grain', params: { seed: { value: 0, keyframes: [{ time: 0, value: 0 }] } } }).error.code, 'NON_ANIMATABLE_PARAM');
  assert.equal(normalizeEffectInstance({ type: 'vignette', shader: 'x' }).error.code, 'UNKNOWN_EFFECT_FIELD');
  assert.equal(normalizeEffectInstance({ type: 'vignette', version: 2 }).error.code, 'EFFECT_VERSION_MISMATCH');
});

test('effect keyframes evaluate deterministically with easing and boundary clamping', () => {
  const instance = {
    effectId: 'fx_curve',
    type: 'vignette',
    params: {
      amount: {
        value: 0,
        keyframes: [
          { time: 0, value: 0, easing: { type: 'linear' } },
          { time: 10, value: 1, easing: { type: 'hold' } },
          { time: 20, value: 0.2 },
        ],
      },
    },
  };
  const before = structuredClone(instance);
  assert.equal(evaluateEffectInstance(instance, -1).params.amount, 0);
  assert.equal(evaluateEffectInstance(instance, 5).params.amount, 0.5);
  assert.equal(evaluateEffectInstance(instance, 15).params.amount, 1);
  assert.equal(evaluateEffectInstance(instance, 20).params.amount, 0.2);
  assert.equal(evaluateEffectInstance(instance, 21).params.amount, 0.2);
  assert.deepEqual(evaluateEffectInstance(instance, 7), evaluateEffectInstance(instance, 7));
  assert.deepEqual(instance, before);
  assert.equal(normalizeEffectInstance({ type: 'vignette', params: { amount: { value: 0, keyframes: [{ time: 2, value: 0 }, { time: 1, value: 1 }] } } }).error.code, 'NON_MONOTONIC_KEYFRAMES');
  const eased = evaluateEffectInstance({
    type: 'vignette',
    params: { amount: { value: 0, keyframes: [{ time: 0, value: 0, easing: { type: 'cubicBezier', x1: 0.42, y1: 0, x2: 1, y2: 1 } }, { time: 10, value: 1 }] } },
  }, 5);
  assert.equal(eased.ok, true);
  assert.ok(eased.params.amount < 0.5);
  assert.equal(normalizeEffectInstance({ type: 'vignette', params: { amount: { value: 0, keyframes: [{ time: 0, value: 0, easing: { type: 'cubicBezier', x1: -1, y1: 0, x2: 1, y2: 1 } }] } } }).error.code, 'INVALID_EASING');
});

test('capability resolution degrades unsupported preview/export combinations in order', () => {
  const instances = [
    { effectId: 'fx_v', type: 'vignette' },
    { effectId: 'fx_g', type: 'grain' },
    { effectId: 'fx_t', type: 'crossDissolve' },
    { effectId: 'fx_x', type: 'pixelate', enabled: false },
  ];
  const preview = resolveEffectCapabilities(instances, 'preview');
  assert.deepEqual(preview.supported.map(({ effectId }) => effectId), ['fx_v', 'fx_t']);
  assert.deepEqual(preview.degraded.map(({ effectId, reason }) => `${effectId}:${reason}`), ['fx_g:UNSUPPORTED_CAPABILITY', 'fx_x:DISABLED']);
  const exported = evaluateEffectStack(instances, 0.5, { target: 'export' });
  assert.equal(exported.capabilities.degraded.length, 4);
  assert.deepEqual(evaluateEffectStack(instances, 0.5, { target: 'export' }), exported);
  assert.equal(resolveEffectCapabilities(instances, 'streaming').error.code, 'INVALID_CAPABILITY_TARGET');
  const disabled = evaluateEffectStack([{ effectId: 'fx_x', type: 'vignette', enabled: false }], 1);
  assert.equal(disabled.effects[0].skipped, 'DISABLED');
});

test('legacy effect documents migrate frame keyframes to time keyframes idempotently', () => {
  const legacy = {
    schemaVersion: 0,
    effects: [{ type: 'vignette', params: { amount: { value: 0, keyframes: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] } } }],
  };
  const migrated = migrateEffectsDocument(legacy);
  assert.equal(migrated.ok, true);
  assert.equal(migrated.migrated, true);
  assert.equal(migrated.effects[0].effectId, 'fx_0');
  assert.deepEqual(migrated.effects[0].params.amount.keyframes, [{ time: 0, value: 0 }, { time: 10, value: 1 }]);
  const again = migrateEffectsDocument(migrated);
  assert.equal(again.ok, true);
  assert.equal(again.migrated, false);
  assert.deepEqual(again.effects, migrated.effects);
  assert.equal(migrateEffectsDocument({ schemaVersion: 2, effects: [] }).error.code, 'UNSUPPORTED_EFFECT_SCHEMA');
  assert.equal(migrateEffectsDocument({ schemaVersion: 1, effects: [{ type: 'unknown' }] }).error.code, 'UNKNOWN_EFFECT');
  assert.equal(migrateEffectsDocument({ schemaVersion: 0, effects: [{ type: 'vignette', script: 'run()' }] }).error.code, 'UNKNOWN_EFFECT_FIELD');
});
