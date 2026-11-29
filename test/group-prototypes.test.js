import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateConstantSpeedDuration,
  suggestConstantSpeed,
  factorAtempo,
  normalizeColorDraft,
  validateImageMetrics,
  recommendLook,
  validateMusicDraft,
  musicGainAtTime,
  validateKeyframes,
  evaluateLinearKeyframes,
  evaluateCurveMapping,
} from '../src/core/group-prototypes.js';

const colorRanges = {
  brightness: { min: -1, max: 1, default: 0 },
  contrast: { min: 0, max: 2, default: 1 },
  saturation: { min: 0, max: 2, default: 1 },
  temperature: { min: -1, max: 1, default: 0 },
};

test('constant speed estimation and target-duration suggestion are inverse and validate bounds', () => {
  assert.equal(estimateConstantSpeedDuration({ sourceInSec: 2, sourceOutSec: 12, rate: 1 }).outputDurationSec, 10);
  const suggestion = suggestConstantSpeed({ sourceDurationSec: 10, targetDurationSec: 5, minRate: 0.5, maxRate: 2 });
  assert.equal(suggestion.rate, 2);
  assert.equal(suggestion.outputDurationSec, 5);
  assert.equal(suggestConstantSpeed({ sourceDurationSec: 10, targetDurationSec: 2, minRate: 0.5, maxRate: 2 }).error.code, 'TARGET_OUTSIDE_RATE_BOUNDS');
  for (const rate of [0, -1, Infinity, NaN]) assert.equal(estimateConstantSpeedDuration({ sourceInSec: 0, sourceOutSec: 1, rate }).ok, false);
  assert.equal(estimateConstantSpeedDuration({ sourceInSec: 2, sourceOutSec: 1, rate: 1 }).ok, false);
});

test('atempo factorization respects caller bounds and reconstructs requested rates', () => {
  for (const rate of [0.125, 0.5, 1, 1.5, 2, 8]) {
    const result = factorAtempo(rate, { minFactor: 0.5, maxFactor: 2 });
    assert.equal(result.ok, true);
    assert.ok(result.factors.every((factor) => factor >= 0.5 && factor <= 2));
    assert.ok(Math.abs(result.product - rate) < 1e-10);
  }
  assert.equal(factorAtempo(0).ok, false);
  const narrow = factorAtempo(3, { minFactor: 0.8, maxFactor: 1.2 });
  assert.equal(narrow.ok, true);
  assert.ok(narrow.factors.every((factor) => factor >= 0.8 && factor <= 1.2));
  assert.ok(Math.abs(narrow.product - 3) < 1e-10);
  assert.equal(factorAtempo(3, { minFactor: 1.1, maxFactor: 1.2 }).ok, false);
});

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
  const second = recommendLook(metrics);
  assert.deepEqual(first, second);
  assert.equal(first.actionable, true);
  assert.ok(first.reasons.length >= 2);
  assert.deepEqual(metrics, before);
  assert.equal(recommendLook({ brightness: 0.5 }).actionable, false);
  assert.equal(recommendLook({ brightness: 0.2, saturation: 0.1, contrast: 0.5, temperature: 0 }, { lowBrightness: Infinity }).ok, false);
});

test('music draft validates trims, fades, loop and gains and computes a fade envelope', () => {
  const draft = { sourceInSec: 1, sourceOutSec: 11, timelineStartSec: 2, loop: false, volume: 0.8, fadeInSec: 2, fadeOutSec: 4, originalAudioGain: 0.5 };
  const before = structuredClone(draft);
  assert.equal(validateMusicDraft(draft).sourceDurationSec, 10);
  assert.equal(musicGainAtTime(draft, 0).gain, 0);
  assert.equal(musicGainAtTime(draft, 1).gain, 0.4);
  assert.equal(musicGainAtTime(draft, 8).gain, 0.4);
  assert.equal(musicGainAtTime(draft, 10).gain, 0);
  assert.equal(validateMusicDraft({ ...draft, fadeInSec: 6, fadeOutSec: 5 }).ok, false);
  assert.equal(validateMusicDraft({ ...draft, volume: 1.1 }).ok, false);
  assert.deepEqual(draft, before);
});

test('keyframe and monotonic curve evaluation are deterministic and reject malformed points', () => {
  const frames = [{ time: 0, value: 2 }, { time: 10, value: 12 }];
  assert.equal(validateKeyframes(frames).ok, true);
  assert.equal(evaluateLinearKeyframes(frames, 0).value, 2);
  assert.equal(evaluateLinearKeyframes(frames, 5).value, 7);
  assert.equal(evaluateLinearKeyframes(frames, 12).value, 12);
  assert.equal(evaluateLinearKeyframes(frames, -1, { outside: 'error' }).ok, false);
  assert.equal(validateKeyframes([{ time: 1, value: 1 }, { time: 1, value: 2 }]).error.code, 'NON_MONOTONIC_KEYFRAMES');
  assert.equal(validateKeyframes([{ time: 0, value: NaN }]).ok, false);
  assert.equal(evaluateCurveMapping([{ time: 0, value: 1 }, { time: 1, value: 3 }], 0.5).value, 2);
  assert.equal(evaluateCurveMapping([{ time: 0, value: 2 }, { time: 1, value: 1 }], 0.5).error.code, 'NON_MONOTONIC_CURVE');
  assert.deepEqual(frames, [{ time: 0, value: 2 }, { time: 10, value: 12 }]);
});
