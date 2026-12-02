import test from 'node:test';
import assert from 'node:assert/strict';
import { validateKeyframes, validateEasing, evaluateKeyframes, evaluateLinearKeyframes, validateCurveMapping, evaluateCurveMapping } from '../src/core/group-prototypes/keyframes.js';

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

test('keyframe easing supports linear, hold and bounded cubic bezier', () => {
  assert.equal(validateEasing({ type: 'linear' }).ok, true);
  assert.equal(validateEasing({ type: 'hold' }).ok, true);
  assert.equal(validateEasing({ type: 'cubicBezier', x1: 0.2, y1: 0, x2: 0.8, y2: 1 }).ok, true);
  assert.equal(validateEasing({ type: 'cubicBezier', x1: -0.1, y1: 0, x2: 1, y2: 1 }).error.code, 'INVALID_EASING');
  assert.equal(validateEasing({ type: 'spring' }).error.code, 'INVALID_EASING');
  const hold = [{ time: 0, value: 1, easing: { type: 'hold' } }, { time: 10, value: 5 }];
  assert.equal(evaluateKeyframes(hold, 9.9).value, 1);
  assert.equal(evaluateKeyframes(hold, 10).value, 5);
  const bezier = [{ time: 0, value: 0, easing: { type: 'cubicBezier', x1: 0.42, y1: 0, x2: 1, y2: 1 } }, { time: 10, value: 1 }];
  assert.ok(evaluateKeyframes(bezier, 2.5).value < 0.25);
  assert.equal(evaluateLinearKeyframes(bezier, 2.5).value, 0.25);
});

test('curve mapping validation rejects too few points and non-monotonic outputs', () => {
  assert.equal(validateCurveMapping([{ time: 0, value: 1 }, { time: 2, value: 3 }]).ok, true);
  assert.equal(validateCurveMapping([{ time: 0, value: 1 }]).error.code, 'INSUFFICIENT_CURVE_POINTS');
  assert.equal(validateCurveMapping([{ time: 0, value: 1 }, { time: 1, value: 1 }]).error.code, 'NON_MONOTONIC_CURVE');
  assert.equal(validateCurveMapping([{ time: 0, value: 1 }, { time: 1, value: 3 }], { valueMax: 2 }).ok, false);
  assert.equal(evaluateCurveMapping([{ time: 0, value: 1 }, { time: 1, value: 3 }], 0.25).value, 1.5);
});
