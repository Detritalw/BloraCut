import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendMeasuredLook, validateMeasuredMetrics } from '../src/core/analyzer/recommendation.js';

test('measured metric validation requires brightness and saturation within normalized bounds', () => {
  assert.equal(validateMeasuredMetrics({ brightness: 0.2, saturation: 0.1 }).complete, true);
  assert.deepEqual(validateMeasuredMetrics({ brightness: 0.2 }).missing, ['saturation']);
  assert.deepEqual(validateMeasuredMetrics({ brightness: 1.1, saturation: 0.1 }).invalid, ['brightness']);
  assert.equal(validateMeasuredMetrics({ brightness: 0.2, saturation: 0.1, unrecognized: 0 }).complete, false);
});

test('measured look recommendation is deterministic, bounded and advisory-only', () => {
  const metrics = { brightness: 0.2, saturation: 0.1, contrast: 0.9 };
  const original = structuredClone(metrics);
  const first = recommendMeasuredLook(metrics);
  assert.deepEqual(first, recommendMeasuredLook(metrics));
  assert.equal(first.actionable, true);
  assert.ok(Math.abs(first.params.brightness - 0.15) < 1e-9);
  assert.ok(Math.abs(first.params.saturation - 1.15) < 1e-9);
  assert.deepEqual(metrics, original);
  assert.equal(recommendMeasuredLook({ brightness: 0.5, saturation: 0.5 }).actionable, false);
  assert.equal(recommendMeasuredLook({ brightness: 0.5 }).actionable, false);
  assert.equal(recommendMeasuredLook({ brightness: 0.9, saturation: 0.5 }).actionable, true);
});
