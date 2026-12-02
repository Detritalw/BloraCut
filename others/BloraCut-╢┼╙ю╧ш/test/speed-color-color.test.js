import test from 'node:test';
import assert from 'node:assert/strict';
import {
  basicColorToCssFilter, buildBasicColorOperation, createBasicColorEffect, effectsToBasicColor,
  normalizeBasicColor, validateBasicColorEffect,
} from '../src/core/speed-color/color.js';

test('basic color normalization applies documented defaults and never mutates input', () => {
  const input = { brightness: 1.5, saturation: -0.5 };
  const before = structuredClone(input);
  assert.deepEqual(normalizeBasicColor({}).values, { brightness: 0, contrast: 0, saturation: 0, temperature: 0, sharpen: 0 });
  const clamped = normalizeBasicColor(input, { mode: 'clamp' });
  assert.equal(clamped.values.brightness, 1);
  assert.equal(clamped.values.saturation, -0.5);
  assert.deepEqual(clamped.adjusted, ['brightness']);
  assert.deepEqual(input, before);
  assert.equal(normalizeBasicColor(input).error.code, 'COLOR_OUT_OF_RANGE');
  assert.equal(normalizeBasicColor({ brightness: Infinity }).ok, false);
  assert.equal(normalizeBasicColor({ command: 'ffmpeg' }).error.code, 'UNKNOWN_COLOR_PARAMETER');
});

test('basic color maps to one controlled basicColor effect and back', () => {
  const created = createBasicColorEffect({ brightness: 0.2, saturation: 0.3 });
  assert.equal(created.ok, true);
  assert.equal(created.neutral, false);
  assert.deepEqual(created.effect, {
    effectId: 'basic-color', type: 'basicColor',
    params: { brightness: 0.2, contrast: 0, saturation: 0.3, temperature: 0, sharpen: 0 },
  });
  assert.deepEqual(effectsToBasicColor([created.effect]), created.effect.params);
  assert.deepEqual(effectsToBasicColor([{ effectId: 'other', type: 'blur', params: {} }]), {
    brightness: 0, contrast: 0, saturation: 0, temperature: 0, sharpen: 0,
  });
  const neutral = createBasicColorEffect({});
  assert.equal(neutral.effect, null);
  assert.equal(neutral.neutral, true);
  assert.equal(validateBasicColorEffect(created.effect).ok, true);
  assert.equal(validateBasicColorEffect({ ...created.effect, keyframes: [] }).ok, false);
  assert.equal(validateBasicColorEffect({ effectId: 'basic-color', type: 'unknown', params: {} }).ok, false);
});

test('CSS preview filter is deterministic, bounded and clearly approximate', () => {
  assert.equal(basicColorToCssFilter({}), 'brightness(1) contrast(1) saturate(1)');
  assert.equal(basicColorToCssFilter({ brightness: 0.2, contrast: -0.5, saturation: 0.5 }), 'brightness(1.2) contrast(0.5) saturate(1.5)');
  assert.match(basicColorToCssFilter({ temperature: 0.5 }), /sepia\(0.175\)/);
  assert.match(basicColorToCssFilter({ temperature: -0.5 }), /hue-rotate\(-12.5deg\)/);
  assert.match(basicColorToCssFilter({ sharpen: 1 }), /contrast\(1.08\)/);
  assert.equal(basicColorToCssFilter({ brightness: 5 }), '');
  assert.deepEqual(basicColorToCssFilter({ saturation: 0.2 }), basicColorToCssFilter({ saturation: 0.2 }));
});

test('color operation builder emits effect.set or effect.remove without command strings', () => {
  const set = buildBasicColorOperation({ clipId: 'clip_one', values: { contrast: 0.1 } });
  assert.deepEqual(set.operation, {
    op: 'effect.set', clipId: 'clip_one',
    effect: { effectId: 'basic-color', type: 'basicColor', params: { brightness: 0, contrast: 0.1, saturation: 0, temperature: 0, sharpen: 0 } },
  });
  const remove = buildBasicColorOperation({ clipId: 'clip_one', values: {} });
  assert.deepEqual(remove.operation, { op: 'effect.remove', clipId: 'clip_one', effectId: 'basic-color' });
  assert.equal(buildBasicColorOperation({ clipId: '', values: {} }).ok, false);
  assert.equal(JSON.stringify(set).includes('/'), false);
});