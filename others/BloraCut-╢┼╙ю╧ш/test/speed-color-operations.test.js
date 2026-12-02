import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSpeedColorOperation, normalizeEffectSetOperation, normalizeSpeedSetOperation,
  validateEffectRemoveOperation, validateEffectSetOperation, validateSpeedSetOperation,
} from '../src/core/speed-color/operations.js';

const effect = {
  effectId: 'basic-color', type: 'basicColor',
  params: { brightness: 0.1, contrast: 0, saturation: 0, temperature: 0, sharpen: 0 },
};

test('speed operation validation accepts only the controlled shape', () => {
  assert.equal(validateSpeedSetOperation({ op: 'clip.speed.set', clipId: 'clip_one', speed: { type: 'constant', rate: 1.5 } }), null);
  assert.equal(validateSpeedSetOperation({ op: 'clip.speed.set', clipId: '', speed: { type: 'constant', rate: 1 } }), 'INVALID_SPEED');
  assert.equal(validateSpeedSetOperation({ op: 'clip.speed.set', clipId: 'clip_one', speed: { type: 'curve', rate: 1 } }), 'INVALID_SPEED');
  assert.equal(validateSpeedSetOperation({ op: 'clip.speed.set', clipId: 'clip_one', speed: { type: 'constant', rate: 5 } }), 'INVALID_SPEED');
  assert.equal(validateSpeedSetOperation({ op: 'clip.speed.set', clipId: 'clip_one', speed: { type: 'constant', rate: 1, command: 'x' } }), 'INVALID_SPEED');
  assert.deepEqual(normalizeSpeedSetOperation({ op: 'clip.speed.set', clipId: 'clip_one', speed: { type: 'constant', rate: 2 } }), {
    op: 'clip.speed.set', clipId: 'clip_one', speed: { type: 'constant', rate: 2 },
  });
});

test('effect operations reject unknown types, params and keyframes', () => {
  assert.equal(validateEffectSetOperation({ op: 'effect.set', clipId: 'clip_one', effect }), null);
  assert.equal(validateEffectSetOperation({ op: 'effect.set', clipId: 'clip_one', effect: { ...effect, type: 'blur' } }), 'INVALID_EFFECT');
  assert.equal(validateEffectSetOperation({ op: 'effect.set', clipId: 'clip_one', effect: { ...effect, keyframes: [] } }), 'INVALID_EFFECT');
  assert.equal(validateEffectSetOperation({ op: 'effect.set', clipId: 'clip_one', effect: { ...effect, params: { ...effect.params, command: 'x' } } }), 'INVALID_EFFECT_PARAMETER');
  assert.equal(validateEffectSetOperation({ op: 'effect.set', clipId: 'clip_one', effect: { ...effect, params: { ...effect.params, contrast: 4 } } }), 'INVALID_EFFECT_PARAMETER');
  assert.equal(validateEffectRemoveOperation({ op: 'effect.remove', clipId: 'clip_one', effectId: 'basic-color' }), null);
  assert.equal(validateEffectRemoveOperation({ op: 'effect.remove', clipId: 'clip_one' }), 'INVALID_EFFECT');
  assert.deepEqual(normalizeEffectSetOperation({ op: 'effect.set', clipId: 'clip_one', effect }), { op: 'effect.set', clipId: 'clip_one', effect });
});

test('operation names are explicitly enumerated', () => {
  for (const op of ['clip.speed.set', 'effect.set', 'effect.remove']) assert.equal(isSpeedColorOperation({ op }), true);
  assert.equal(isSpeedColorOperation({ op: 'clip.speed.clear' }), false);
  assert.equal(isSpeedColorOperation(null), false);
});