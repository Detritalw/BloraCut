import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateKeyframes,
  evaluateKeyframes,
  evaluateLinearKeyframes,
  evaluateCurveMapping,
} from '../src/core/group-prototypes/keyframes.js';

test('keyframe validation rejects malformed, non-monotonic and out-of-domain points', () => {
  assert.equal(validateKeyframes([]).error.code, 'INVALID_KEYFRAMES');
  assert.equal(validateKeyframes(null).ok, false);
  assert.equal(validateKeyframes([{ time: 1, value: 1 }, { time: 1, value: 2 }]).error.code, 'NON_MONOTONIC_KEYFRAMES');
  assert.equal(validateKeyframes([{ time: 0, value: NaN }]).error.code, 'INVALID_KEYFRAME_VALUE');
  assert.equal(validateKeyframes([{ time: 0, value: 5 }], { valueMax: 4 }).error.code, 'INVALID_KEYFRAME_VALUE');
  assert.equal(validateKeyframes([{ time: 0, value: 1 }], { valueMin: 2, valueMax: 1 }).error.code, 'INVALID_VALUE_DOMAIN');
  assert.equal(validateKeyframes([{ time: 0, value: 1, easing: { type: 'bounce' } }]).error.code, 'INVALID_KEYFRAME_VALUE');
  assert.equal(validateKeyframes([{ time: 0, value: 1, easing: { type: 'cubicBezier', x1: 1.2, y1: 0, x2: 1, y2: 1 } }]).ok, false);
  assert.equal(validateKeyframes([{ time: 0, value: 1, easing: { type: 'cubicBezier', x1: 0.2, y1: 0, x2: 0.8, y2: 1 } }]).ok, true);
});

test('linear keyframe evaluation is deterministic, clamped and does not mutate input', () => {
  const frames = [{ time: 0, value: 2 }, { time: 10, value: 12 }];
  assert.equal(evaluateKeyframes(frames, 0).value, 2);
  assert.equal(evaluateKeyframes(frames, 5).value, 7);
  assert.equal(evaluateKeyframes(frames, 10).value, 12);
  assert.deepEqual(evaluateKeyframes(frames, -1), { ...evaluateKeyframes(frames, -1), value: 2, mode: 'clamped' });
  assert.equal(evaluateKeyframes(frames, 12, { outside: 'error' }).error.code, 'TIME_OUTSIDE_KEYFRAMES');
  assert.equal(evaluateKeyframes(frames, Infinity).error.code, 'INVALID_EVALUATION');
  assert.equal(evaluateKeyframes(frames, 5, { outside: 'wrap' }).error.code, 'INVALID_EVALUATION');
  assert.equal(evaluateKeyframes([...frames, { time: 20, value: 22 }], 5).mode, 'interpolated');
  assert.equal(evaluateLinearKeyframes(frames, 5).value, 7);
  assert.deepEqual(frames, [{ time: 0, value: 2 }, { time: 10, value: 12 }]);
});

test('value domain clamps evaluated output while invalid keyframes remain rejected', () => {
  const frames = [{ time: 0, value: 0 }, { time: 1, value: 10 }];
  assert.equal(evaluateKeyframes(frames, 0.5, { valueMin: 0, valueMax: 4 }).value, 4);
  assert.equal(evaluateKeyframes(frames, 0.5, { valueMin: 6, valueMax: 9 }).value, 6);
  assert.equal(evaluateKeyframes(frames, 0.5, { valueMin: 9, valueMax: 6 }).error.code, 'INVALID_VALUE_DOMAIN');
});

test('hold easing keeps the previous value until the next keyframe', () => {
  const frames = [{ time: 0, value: 1, easing: { type: 'hold' } }, { time: 10, value: 5 }];
  assert.equal(evaluateKeyframes(frames, 9.999).value, 1);
  assert.equal(evaluateKeyframes(frames, 9.999).mode, 'held');
  assert.equal(evaluateKeyframes(frames, 10).value, 5);
});

test('cubic bezier easing is bounded, monotonic and deterministic', () => {
  const frames = [
    { time: 0, value: 0, easing: { type: 'cubicBezier', x1: 0.42, y1: 0, x2: 0.58, y2: 1 } },
    { time: 1, value: 10 },
  ];
  const midpoint = evaluateKeyframes(frames, 0.5).value;
  assert.equal(midpoint, 5);
  let previous = -1;
  for (let step = 0; step <= 20; step += 1) {
    const value = evaluateKeyframes(frames, step / 20).value;
    assert.ok(value >= previous);
    previous = value;
  }
  assert.deepEqual(evaluateKeyframes(frames, 0.37), evaluateKeyframes(frames, 0.37));
  const flat = [{ time: 0, value: 0, easing: { type: 'cubicBezier', x1: 0.25, y1: 0.5, x2: 0.75, y2: 0.5 } }, { time: 1, value: 10 }];
  assert.ok(evaluateKeyframes(flat, 0.5).value > 0 && evaluateKeyframes(flat, 0.5).value < 10);
});

test('curve mapping rejects non-monotonic outputs and supports monotone cubic interpolation', () => {
  const linear = [{ time: 0, value: 1 }, { time: 1, value: 3 }];
  assert.equal(evaluateCurveMapping(linear, 0.5).value, 2);
  assert.equal(evaluateCurveMapping(linear, 0.5, { interpolation: 'monotoneCubic' }).value, 2);
  assert.equal(evaluateCurveMapping(linear, -1).value, 1);
  assert.equal(evaluateCurveMapping(linear, -1, { outside: 'error' }).ok, false);
  assert.equal(evaluateCurveMapping([{ time: 0, value: 2 }, { time: 1, value: 1 }], 0.5).error.code, 'NON_MONOTONIC_CURVE');
  assert.equal(evaluateCurveMapping(linear, 0.5, { interpolation: 'spline' }).error.code, 'INVALID_CURVE');
  assert.equal(evaluateCurveMapping([{ time: 0, value: 1 }, { time: 1, value: 2 }], 0.4, { interpolation: 'monotoneCubic' }).value, 1.4);
});

test('monotone cubic curve mapping stays within the segment and deterministic', () => {
  const points = [
    { time: 0, value: 0 },
    { time: 1, value: 0.2 },
    { time: 2, value: 0.9 },
    { time: 3, value: 1 },
  ];
  let previous = -1;
  for (let step = 0; step <= 30; step += 1) {
    const time = step / 10;
    const result = evaluateCurveMapping(points, time, { interpolation: 'monotoneCubic' });
    assert.equal(result.ok, true);
    assert.ok(result.value >= 0 && result.value <= 1);
    assert.ok(result.value >= previous);
    previous = result.value;
    assert.deepEqual(result, evaluateCurveMapping(points, time, { interpolation: 'monotoneCubic' }));
  }
});