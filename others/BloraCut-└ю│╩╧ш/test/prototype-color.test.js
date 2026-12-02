import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeColorDraft, validateImageMetrics, recommendLook } from '../src/core/group-prototypes/color.js';

const colorRanges = {
  brightness: { min: -1, max: 1, default: 0 },
  contrast: { min: 0, max: 2, default: 1 },
  saturation: { min: 0, max: 2, default: 1 },
  temperature: { min: -1, max: 1, default: 0 },
};

test('color draft applies explicit ranges without mutating input', () => {
  const input = { brightness: 1.5, contrast: 1, saturation: 0.8, temperature: -0.1 };
  const before = structuredClone(input);
  const clamped = normalizeColorDraft(input, colorRanges, { mode: 'clamp' });
  assert.equal(clamped.values.brightness, 1);
  assert.deepEqual(clamped.adjusted, ['brightness']);
  assert.deepEqual(input, before);
  assert.equal(normalizeColorDraft(input, colorRanges).error.code, 'COLOR_OUT_OF_RANGE');
  assert.equal(normalizeColorDraft({}, colorRanges).values.brightness, 0);
  assert.equal(normalizeColorDraft({ brightness: Infinity }, colorRanges).ok, false);
});

test('metrics validation and recommendations are deterministic and advisory-only', () => {
  assert.equal(validateImageMetrics({ brightness: 0.2, saturation: 0.1, contrast: 0.5, temperature: 0 }).complete, true);
  assert.equal(validateImageMetrics({ brightness: NaN }).complete, false);
  const metrics = { brightness: 0.2, saturation: 0.1, contrast: 0.9, temperature: 0 };
  const before = structuredClone(metrics);
  const first = recommendLook(metrics);
  assert.deepEqual(first, recommendLook(metrics));
  assert.equal(first.actionable, true);
  assert.ok(first.reasons.length >= 2);
  assert.deepEqual(metrics, before);
  assert.equal(recommendLook({ brightness: 0.5 }).actionable, false);
  assert.equal(recommendLook({ brightness: 0.2, saturation: 0.5, contrast: 0.5, temperature: 0 }).actionable, true);
  assert.equal(recommendLook({ brightness: 0.2, saturation: 0.1, contrast: 0.5, temperature: 0 }, { lowBrightness: Infinity }).ok, false);
});
