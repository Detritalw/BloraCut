import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClipSpeedOperation, computeAtempoChain, computeSpeedPlan, estimateConstantSpeedDuration,
  factorAtempo, normalizeSpeedRate, suggestConstantSpeed,
} from '../src/core/speed-color/speed.js';

test('constant speed plans map source duration to timeline output and preserve audio intent', () => {
  const plan = computeSpeedPlan({ sourceInSec: 2, sourceOutSec: 12, rate: 2 });
  assert.equal(plan.ok, true);
  assert.equal(plan.sourceDurationSec, 10);
  assert.equal(plan.outputDurationSec, 5);
  assert.deepEqual(plan.speed, { type: 'constant', rate: 2 });
  assert.deepEqual(plan.audio.factors, [2]);
  assert.equal(plan.audio.mode, 'atempo');
  assert.deepEqual(computeSpeedPlan({ sourceInSec: 0, sourceOutSec: 1, rate: 1 }).audio, { mode: 'source', factors: [1], product: 1 });
  assert.deepEqual(plan, computeSpeedPlan({ sourceInSec: 2, sourceOutSec: 12, rate: 2 }));
});

test('speed rate limits reject invalid values instead of silently clamping', () => {
  for (const rate of [0.25, 1, 4]) assert.equal(normalizeSpeedRate(rate).ok, true);
  for (const rate of [0, 0.2499, 4.0001, -1, Infinity, NaN, '1']) assert.equal(normalizeSpeedRate(rate).ok, false);
  assert.equal(normalizeSpeedRate(0).error.code, 'OUT_OF_RANGE');
  assert.equal(computeSpeedPlan({ sourceInSec: 0, sourceOutSec: 1, rate: 0 }).ok, false);
  assert.equal(computeSpeedPlan({ sourceInSec: 2, sourceOutSec: 1, rate: 1 }).ok, false);
  assert.equal(computeSpeedPlan({ sourceInSec: 0, sourceOutSec: 1, rate: 1, minRate: Infinity }).ok, false);
  assert.equal(computeSpeedPlan({ sourceInSec: 0, sourceOutSec: 1, rate: 1, minAtempoFactor: NaN }).ok, false);
});

test('atempo chains stay inside factor bounds and reconstruct the requested rate', () => {
  for (const rate of [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]) {
    const chain = computeAtempoChain(rate, { minFactor: 0.5, maxFactor: 2 });
    assert.equal(chain.ok, true);
    assert.ok(chain.factors.every((factor) => factor >= 0.5 && factor <= 2));
    assert.ok(Math.abs(chain.product - rate) < 1e-9);
  }
  assert.deepEqual(computeAtempoChain(0.25).factors, [0.5, 0.5]);
  assert.deepEqual(computeAtempoChain(4).factors, [2, 2]);
  assert.equal(computeAtempoChain(0).ok, false);
  assert.equal(computeAtempoChain(3, { minFactor: 1.1, maxFactor: 1.2 }).ok, false);
  assert.deepEqual(factorAtempo(2), computeAtempoChain(2));
});

test('target-duration suggestion is bounded and inverse to duration estimation', () => {
  const suggestion = suggestConstantSpeed({ sourceDurationSec: 10, targetDurationSec: 5, minRate: 0.5, maxRate: 2 });
  assert.equal(suggestion.ok, true);
  assert.equal(suggestion.rate, 2);
  assert.equal(suggestion.outputDurationSec, 5);
  assert.equal(suggestConstantSpeed({ sourceDurationSec: 10, targetDurationSec: 2, minRate: 0.5, maxRate: 2 }).error.code, 'TARGET_OUTSIDE_RATE_BOUNDS');
  assert.equal(suggestConstantSpeed({ sourceDurationSec: 0, targetDurationSec: 2, minRate: 0.5, maxRate: 2 }).ok, false);
  const estimate = estimateConstantSpeedDuration({ sourceInSec: 2, sourceOutSec: 12, rate: 2 });
  assert.equal(estimate.outputDurationSec, suggestion.outputDurationSec);
});

test('speed operation builder returns only structured clip data', () => {
  const result = buildClipSpeedOperation({ clipId: 'clip_one', rate: 1.5 });
  assert.deepEqual(result.operation, { op: 'clip.speed.set', clipId: 'clip_one', speed: { type: 'constant', rate: 1.5 } });
  assert.equal(buildClipSpeedOperation({ clipId: '', rate: 1 }).ok, false);
  assert.equal(buildClipSpeedOperation({ clipId: 'clip_one', rate: 8 }).ok, false);
  assert.equal(JSON.stringify(result).includes('ffmpeg'), false);
});