import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateConstantSpeedDuration, suggestConstantSpeed, factorAtempo } from '../src/core/group-prototypes/speed.js';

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
