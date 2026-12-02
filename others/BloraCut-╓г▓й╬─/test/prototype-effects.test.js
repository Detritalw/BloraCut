import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EFFECT_REGISTRY,
  getEffectDefinition,
  listEffectDefinitions,
  validateEffectDefinition,
  validateEffectRegistry,
  validParamValue,
} from '../src/core/group-prototypes/effect-registry.js';
import {
  validateEffectInstance,
  normalizeEffectInstance,
  evaluateEffectParams,
  evaluateEffectStack,
  migrateEffectInstance,
} from '../src/core/group-prototypes/effects.js';
import { describeEffectPanel } from '../src/core/group-prototypes/effect-panel.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('default effect registry is controlled, valid and marks renderer support honestly', () => {
  assert.ok(EFFECT_REGISTRY.length >= 6);
  assert.equal(validateEffectRegistry(listEffectDefinitions()).ok, true);
  const types = listEffectDefinitions().map((definition) => definition.type);
  assert.equal(new Set(types).size, types.length);
  for (const definition of listEffectDefinitions()) {
    assert.equal(validateEffectDefinition(definition).ok, true, definition.type);
    assert.equal(definition.capabilities.export, 'unsupported');
    assert.equal(definition.capabilities.preview, 'prototype');
  }
  assert.equal(getEffectDefinition('grain').deterministic, true);
  assert.equal(getEffectDefinition('crossDissolve').inputCount, 2);
  assert.equal(getEffectDefinition('missing'), undefined);
});

test('effect definition validation rejects malformed schemas', () => {
  const opacity = clone(getEffectDefinition('opacity'));
  assert.equal(validateEffectDefinition({ ...opacity, params: [] }).ok, false);
  const duplicated = clone(opacity);
  duplicated.params.push({ ...duplicated.params[0] });
  assert.equal(validateEffectDefinition(duplicated).error.code, 'INVALID_EFFECT_DEFINITION');
  const animatedBoolean = clone(opacity);
  animatedBoolean.params[0].type = 'boolean';
  animatedBoolean.params[0].default = true;
  assert.equal(validateEffectDefinition(animatedBoolean).ok, false);
  const missingCost = clone(opacity);
  delete missingCost.cost;
  assert.equal(validateEffectDefinition(missingCost).ok, false);
  assert.equal(validateEffectDefinition({ ...opacity, type: 'bad type' }).ok, false);
  assert.equal(validateEffectRegistry([opacity, opacity]).ok, false);
  assert.equal(validateEffectRegistry({}).error.code, 'INVALID_EFFECT_REGISTRY');
});

test('parameter schemas validate declared types and ranges', () => {
  const opacity = getEffectDefinition('opacity').params[0];
  const quality = getEffectDefinition('gaussianBlur').params[1];
  assert.equal(validParamValue(opacity, 0.5), true);
  assert.equal(validParamValue(opacity, 1.5), false);
  assert.equal(validParamValue(opacity, NaN), false);
  assert.equal(validParamValue(quality, 'high'), true);
  assert.equal(validParamValue(quality, 'ultra'), false);
  assert.equal(validParamValue({ type: 'boolean' }, true), true);
  assert.equal(validParamValue({ type: 'color' }, '#11223344'), true);
  assert.equal(validParamValue({ type: 'color' }, 'red'), false);
  assert.equal(validParamValue({ type: 'vec2' }, [1, 2]), true);
  assert.equal(validParamValue({ type: 'vec2' }, [1]), false);
  assert.equal(validParamValue({ type: 'unknown' }, 1), false);
});

test('effect instance validation fills defaults and rejects undeclared or invalid params', () => {
  const valid = validateEffectInstance({ effectId: 'fx_opacity', type: 'opacity', params: { opacity: 0.25 } });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.instance.params, { opacity: 0.25 });
  assert.deepEqual(valid.instance.keyframes, {});
  assert.equal(valid.instance.enabled, true);
  const gaussian = validateEffectInstance({ effectId: 'fx_blur', type: 'gaussianBlur' });
  assert.equal(gaussian.ok, true);
  assert.deepEqual(gaussian.instance.params, { radius: 0, quality: 'preview' });
  assert.equal(validateEffectInstance({ type: 'opacity' }).error.code, 'MISSING_EFFECT_ID');
  assert.equal(validateEffectInstance({ effectId: 'x', type: 'missing' }).error.code, 'UNKNOWN_EFFECT_TYPE');
  assert.equal(validateEffectInstance({ effectId: 'x', type: 'opacity', params: { unknown: 1 } }).error.code, 'UNKNOWN_EFFECT_PARAM');
  assert.equal(validateEffectInstance({ effectId: 'x', type: 'opacity', params: { opacity: 2 } }).error.code, 'INVALID_EFFECT_PARAM');
  assert.equal(validateEffectInstance({ effectId: 'x', type: 'opacity', version: 2 }).error.code, 'UNSUPPORTED_EFFECT_VERSION');
  assert.equal(validateEffectInstance({ effectId: 'x', type: 'opacity', keyframes: { opacity: [{ time: 0, value: 0 }] } }).ok, true);
  assert.equal(validateEffectInstance({ effectId: 'x', type: 'grain', keyframes: { seed: [{ time: 0, value: 0 }] } }).error.code, 'NON_ANIMATABLE_PARAM');
  assert.equal(validateEffectInstance({ effectId: 'x', type: 'opacity', keyframes: { opacity: [{ time: 0, value: 2 }] } }).error.code, 'INVALID_KEYFRAME_VALUE');
});

test('normalization clamps static and animated values into schema ranges', () => {
  const normalized = normalizeEffectInstance({ effectId: 'fx', type: 'opacity', params: { opacity: 5 }, keyframes: { opacity: [{ time: 0, value: -1 }, { time: 1, value: 3 }] } });
  assert.equal(normalized.ok, true);
  assert.equal(normalized.instance.params.opacity, 1);
  assert.deepEqual(normalized.instance.keyframes.opacity, [{ time: 0, value: 0 }, { time: 1, value: 1 }]);
  const blur = normalizeEffectInstance({ effectId: 'blur', type: 'gaussianBlur', params: { radius: -20 } });
  assert.equal(blur.instance.params.radius, 0);
  assert.equal(normalizeEffectInstance({ effectId: 'x', type: 'opacity', params: { opacity: 'high' } }).ok, false);
});

test('effect parameter evaluation is deterministic and honors keyframes', () => {
  const instance = {
    effectId: 'fx_opacity',
    type: 'opacity',
    params: { opacity: 0.5 },
    keyframes: { opacity: [{ time: 0, value: 0, easing: { type: 'hold' } }, { time: 2, value: 1 }] },
  };
  const first = evaluateEffectParams(instance, 1);
  assert.equal(first.ok, true);
  assert.equal(first.values.opacity, 0);
  assert.deepEqual(first.animated, ['opacity']);
  assert.equal(evaluateEffectParams(instance, 3).values.opacity, 1);
  assert.deepEqual(evaluateEffectParams(instance, 1), first);
  assert.deepEqual(instance.keyframes.opacity, [{ time: 0, value: 0, easing: { type: 'hold' } }, { time: 2, value: 1 }]);
  assert.equal(evaluateEffectParams(instance, Infinity).error.code, 'INVALID_EVALUATION');
  assert.equal(evaluateEffectParams({ ...instance, keyframes: { opacity: [{ time: 1, value: 0 }, { time: 1, value: 1 }] } }, 1).parameter, 'opacity');
});

test('effect stack preserves order and rejects duplicate identities', () => {
  const opacity = { effectId: 'a', type: 'opacity', params: { opacity: 0.5 } };
  const grain = { effectId: 'b', type: 'grain', params: { amount: 0.2, seed: 42 } };
  const stack = evaluateEffectStack([opacity, grain], 0);
  assert.equal(stack.ok, true);
  assert.deepEqual(stack.results.map((item) => item.effectId), ['a', 'b']);
  assert.equal(stack.results[1].values.seed, 42);
  assert.deepEqual(evaluateEffectStack([opacity, grain], 0), stack);
  assert.equal(evaluateEffectStack([opacity, { ...opacity }], 0).error.code, 'DUPLICATE_EFFECT_ID');
  assert.equal(evaluateEffectStack([opacity, { effectId: 'c', type: 'missing' }], 0).error.code, 'INVALID_EFFECT_STACK');
  assert.equal(evaluateEffectStack({}, 0).error.code, 'INVALID_EFFECT_STACK');
  assert.deepEqual(evaluateEffectStack([], 0).results, []);
});

test('panel descriptors expose groups, controls, capabilities and evaluated values', () => {
  const panel = describeEffectPanel('gaussianBlur', { instance: { effectId: 'blur', type: 'gaussianBlur', params: { radius: 12 } }, time: 0 }).panel;
  assert.equal(panel.effectType, 'gaussianBlur');
  assert.equal(panel.exportable, false);
  assert.equal(panel.supportsDuration, false);
  assert.equal(panel.capabilities.preview, 'prototype');
  assert.deepEqual(panel.groups.map((group) => group.title), ['模糊']);
  assert.equal(panel.groups[0].params[0].key, 'radius');
  assert.equal(panel.groups[0].params[0].control, 'slider');
  assert.equal(panel.groups[0].params[0].value, 12);
  assert.equal(describeEffectPanel('crossDissolve').panel.supportsDuration, true);
  assert.equal(describeEffectPanel('crossDissolve').panel.groups[0].params[0].value, 0);
  assert.equal(describeEffectPanel('missing').error.code, 'UNKNOWN_EFFECT_TYPE');
  assert.equal(describeEffectPanel('opacity', { instance: { effectId: 'x', type: 'opacity', version: 2 } }).error.code, 'UNSUPPORTED_EFFECT_VERSION');
});

test('legacy effect instances migrate idempotently', () => {
  const legacy = { id: 'fx_legacy', type: 'opacity', params: { opacity: 0.4 } };
  const migrated = migrateEffectInstance(legacy);
  assert.equal(migrated.ok, true);
  assert.equal(migrated.migrated, true);
  assert.equal(migrated.instance.effectId, 'fx_legacy');
  assert.equal(migrated.instance.version, 1);
  assert.equal(migrated.instance.params.opacity, 0.4);
  const again = migrateEffectInstance(migrated.instance);
  assert.equal(again.migrated, false);
  assert.deepEqual(again.instance, migrated.instance);
  assert.equal(migrateEffectInstance({ type: 'opacity' }).error.code, 'MISSING_EFFECT_ID');
  assert.equal(migrateEffectInstance({ effectId: 'x', type: 'opacity', version: 9 }).error.code, 'UNSUPPORTED_EFFECT_VERSION');
});