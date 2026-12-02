import test from 'node:test';
import assert from 'node:assert/strict';
import { validateKeyframes, evaluateLinearKeyframes, evaluateCurveMapping } from '../src/core/group-prototypes/keyframes.js';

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
