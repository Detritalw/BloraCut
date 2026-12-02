import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateMetrics, measureRgb24, median, sampleFrameIndexes } from '../src/core/analyzer/sampling.js';

test('RGB metric formula distinguishes dark, bright, gray and saturated samples', () => {
  const black = Buffer.alloc(160 * 90 * 3, 0);
  const white = Buffer.alloc(160 * 90 * 3, 255);
  const red = Buffer.alloc(160 * 90 * 3);
  for (let offset = 0; offset < red.length; offset += 3) { red[offset] = 255; red[offset + 1] = 0; red[offset + 2] = 0; }
  assert.equal(measureRgb24(black).brightness, 0);
  assert.equal(measureRgb24(white).brightness, 1);
  assert.equal(measureRgb24(black).saturation, 0);
  assert.equal(measureRgb24(white).saturation, 0);
  assert.equal(measureRgb24(red).saturation, 1);
  assert.throws(() => measureRgb24(Buffer.alloc(3)), { code: 'INVALID_FRAME_BYTES' });
});

test('sampling indexes stay bounded and aggregate metrics use medians', () => {
  assert.deepEqual(sampleFrameIndexes(1, 1), [0]);
  assert.deepEqual(sampleFrameIndexes(3, 1), [0, 1, 2]);
  assert.deepEqual(aggregateMetrics([{ brightness: 0.1, saturation: 0.9 }, { brightness: 0.8, saturation: 0.2 }, { brightness: 0.3, saturation: 0.6 }]), { brightness: 0.3, saturation: 0.6 });
});

test('sampling and median reject invalid numeric inputs explicitly', () => {
  for (const [durationSec, frameRate] of [[0, 24], [-1, 24], [3, 0], [Infinity, 24], [3, NaN]]) {
    assert.throws(() => sampleFrameIndexes(durationSec, frameRate), { code: 'INVALID_SAMPLING_INPUT' });
  }
  for (const values of [[], [1, Infinity], null]) {
    assert.throws(() => median(values), { code: 'INVALID_METRICS' });
  }
});
