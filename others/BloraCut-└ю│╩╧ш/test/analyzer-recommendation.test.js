import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRecommendationThresholds, recommendMeasuredLook, validateMeasuredMetrics } from '../src/core/analyzer/recommendation.js';
import { EFFECT_DEFINITIONS, isStructuredEffect } from '../src/core/analyzer/effects.js';
import { RECOMMENDATION_SCHEMA_VERSION } from '../src/core/analyzer/contract.js';

test('measured metric validation requires brightness and saturation within normalized bounds', () => {
  assert.equal(validateMeasuredMetrics({ brightness: 0.2, saturation: 0.1 }).complete, true);
  assert.equal(validateMeasuredMetrics({ brightness: 0.2, saturation: 0.1, contrast: 0.3, noise: 0.2 }).complete, true);
  assert.deepEqual(validateMeasuredMetrics({ brightness: 0.2 }).missing, ['saturation']);
  assert.deepEqual(validateMeasuredMetrics({ brightness: 1.1, saturation: 0.1 }).invalid, ['brightness']);
  assert.equal(validateMeasuredMetrics({ brightness: 0.2, saturation: 0.1, unrecognized: 0 }).complete, false);
  assert.equal(validateMeasuredMetrics({ brightness: Number.NaN, saturation: 0.1 }).complete, false);
  assert.equal(validateMeasuredMetrics(null).ok, false);
});

test('measured look recommendation is deterministic, explainable and uses the shared Effect shape', () => {
  const metrics = { brightness: 0.2, saturation: 0.1, contrast: 0.9, temperature: 0.7, sharpness: 0.02, noise: 0.9, sceneChange: 0.4 };
  const original = structuredClone(metrics);
  const first = recommendMeasuredLook(metrics);
  assert.deepEqual(first, recommendMeasuredLook(metrics));
  assert.equal(first.schemaVersion, RECOMMENDATION_SCHEMA_VERSION);
  assert.equal(first.actionable, true);
  assert.equal(first.presetId, 'low-light-lift');
  assert.deepEqual(first.presetIds, [
    'low-light-lift', 'vivid-boost', 'contrast-soften', 'warm-cast-neutralize', 'clarity-boost',
  ]);
  assert.ok(first.structuredEffects.length >= 4);
  assert.equal(first.structuredEffect.type, first.structuredEffects[0].type);
  for (const effect of first.structuredEffects) {
    assert.equal(isStructuredEffect(effect), true);
    assert.deepEqual(Object.keys(effect), ['effectId', 'type', 'params', 'keyframes']);
    const definition = EFFECT_DEFINITIONS[effect.type];
    for (const [key, value] of Object.entries(effect.params)) {
      assert.ok(value >= definition.params[key].min && value <= definition.params[key].max);
    }
  }
  assert.ok(Math.abs(first.structuredEffects[0].params.brightness - 0.108) < 1e-9);
  assert.ok(first.reasons.some((reason) => reason.includes('噪点')));
  assert.ok(first.reasons.some((reason) => reason.includes('画面变化')));
  assert.deepEqual(metrics, original);
  assert.equal(first.limitations.some((item) => item.includes('advisory only')), true);
  const serialized = JSON.stringify(first);
  assert.equal(serialized.includes('ffmpeg'), false);
  assert.equal(/[A-Za-z]:\\|\/(?:private|home|media)\//.test(serialized), false);
});

test('recommendation clamps extreme metrics and skips invalid optional metrics', () => {
  const extreme = recommendMeasuredLook({ brightness: 0, saturation: 0, contrast: 0, temperature: 1, sharpness: 0, noise: 1, sceneChange: 1 });
  assert.equal(extreme.actionable, true);
  for (const effect of extreme.structuredEffects) {
    assert.equal(isStructuredEffect(effect), true);
  }
  const invalidOptional = recommendMeasuredLook({ brightness: 0.5, saturation: 0.5, contrast: Number.NaN, noise: 2 });
  assert.equal(invalidOptional.actionable, false);
  assert.equal(invalidOptional.presetId, 'no-change');
  assert.ok(invalidOptional.limitations.some((item) => item.includes('contrast')));
});

test('recommendation handles threshold boundaries, missing metrics and configurable policy', () => {
  assert.equal(recommendMeasuredLook({ brightness: 0.32, saturation: 0.22 }).actionable, false);
  assert.equal(recommendMeasuredLook({ brightness: 0.75, saturation: 0.82 }).actionable, false);
  const missing = recommendMeasuredLook({ brightness: 0.5 });
  assert.equal(missing.actionable, false);
  assert.equal(missing.presetId, 'insufficient-metrics');
  assert.equal(missing.confidence, 0);
  const custom = recommendMeasuredLook({ brightness: 0.5, saturation: 0.5 }, { thresholds: { lowBrightness: 0.6 } });
  assert.equal(custom.presetId, 'low-light-lift');
  assert.equal(custom.thresholds.lowBrightness, 0.6);
  assert.throws(() => normalizeRecommendationThresholds({ lowBrightness: 0.9, highBrightness: 0.8 }), /lowBrightness/);
  assert.throws(() => normalizeRecommendationThresholds({ lowBrightness: Number.NaN }), /finite/);
  assert.throws(() => normalizeRecommendationThresholds(null), /object/);
});

test('no-change recommendation remains serializable without effects', () => {
  const result = recommendMeasuredLook({ brightness: 0.5, saturation: 0.5, contrast: 0.4, temperature: 0, sharpness: 0.4, noise: 0.1, sceneChange: 0 });
  assert.equal(result.actionable, false);
  assert.equal(result.presetId, 'no-change');
  assert.equal(result.structuredEffect, null);
  assert.deepEqual(result.structuredEffects, []);
  assert.doesNotThrow(() => JSON.stringify(result));
});

test('flat black, white and gray frames do not receive ineffective detail-based advice', () => {
  for (const metrics of [
    { brightness: 0, saturation: 0, contrast: 0, temperature: 0, sharpness: 0 },
    { brightness: 0.99, saturation: 0, contrast: 0, temperature: 0, sharpness: 0 },
    { brightness: 0.5, saturation: 0, contrast: 0, temperature: 0, sharpness: 0 },
  ]) {
    const result = recommendMeasuredLook(metrics);
    assert.equal(result.structuredEffects.every((effect) => effect.type === 'brightnessContrast'), true);
  }
  const gray = recommendMeasuredLook({ brightness: 0.5, saturation: 0, contrast: 0, temperature: 0.9, sharpness: 0 });
  assert.equal(gray.actionable, false);
  assert.equal(gray.structuredEffects.length, 0);
});