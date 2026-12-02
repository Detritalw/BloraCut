import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSceneChanges, measureFrame, measureRgb24, SIGNATURE_COLUMNS, SIGNATURE_ROWS } from '../src/core/analyzer/metrics.js';
import { HEIGHT, WIDTH } from '../src/core/analyzer/contract.js';

function solid(red, green, blue) {
  const buffer = Buffer.alloc(WIDTH * HEIGHT * 3);
  for (let offset = 0; offset < buffer.length; offset += 3) {
    buffer[offset] = red;
    buffer[offset + 1] = green;
    buffer[offset + 2] = blue;
  }
  return buffer;
}

function checker() {
  const buffer = Buffer.alloc(WIDTH * HEIGHT * 3);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const value = (x + y) % 2 === 0 ? 255 : 0;
      const offset = (y * WIDTH + x) * 3;
      buffer[offset] = value;
      buffer[offset + 1] = value;
      buffer[offset + 2] = value;
    }
  }
  return buffer;
}

function noisy() {
  const buffer = Buffer.alloc(WIDTH * HEIGHT * 3);
  for (let index = 0; index < WIDTH * HEIGHT; index += 1) {
    const value = 128 + ((index * 73 + 41) % 9) - 4;
    buffer[index * 3] = value;
    buffer[index * 3 + 1] = value;
    buffer[index * 3 + 2] = value;
  }
  return buffer;
}

test('frame metrics separate brightness, saturation and warm/cool cast proxies', () => {
  const black = measureRgb24(solid(0, 0, 0));
  const white = measureRgb24(solid(255, 255, 255));
  const gray = measureRgb24(solid(128, 128, 128));
  const red = measureRgb24(solid(255, 0, 0));
  const blue = measureRgb24(solid(0, 0, 255));
  assert.equal(black.brightness, 0);
  assert.equal(white.brightness, 1);
  assert.ok(Math.abs(gray.brightness - 0.502) < 0.005);
  assert.equal(black.saturation, 0);
  assert.equal(white.saturation, 0);
  assert.equal(red.saturation, 1);
  assert.ok(red.temperature > 0.9);
  assert.ok(blue.temperature < -0.9);
  assert.equal(gray.temperature, 0);
  for (const metrics of [black, white, gray, red, blue]) {
    assert.ok(metrics.contrast >= 0 && metrics.contrast <= 1);
    assert.ok(metrics.sharpness >= 0 && metrics.sharpness <= 1);
    assert.ok(metrics.noise >= 0 && metrics.noise <= 1);
  }
});

test('contrast, sharpness and noise proxies respond to synthetic patterns', () => {
  const flat = measureRgb24(solid(64, 64, 64));
  const edge = measureRgb24(checker());
  const noise = measureRgb24(noisy());
  assert.ok(flat.contrast < 1e-9);
  assert.equal(flat.sharpness, 0);
  assert.ok(flat.noise < 1e-9);
  assert.ok(edge.contrast > 0.9);
  assert.ok(edge.sharpness > 0.9);
  assert.ok(noise.noise > flat.noise);
  assert.ok(noise.noise <= 1);
});

test('frame signatures and scene change deltas are deterministic and bounded', () => {
  const dark = measureFrame(solid(0, 0, 0));
  const bright = measureFrame(solid(255, 255, 255));
  assert.equal(dark.signature.length, SIGNATURE_COLUMNS * SIGNATURE_ROWS);
  assert.ok(dark.signature.every((value) => value === 0));
  assert.ok(bright.signature.every((value) => value === 1));
  const scene = calculateSceneChanges([dark, bright, bright], [0, 1, 2], 0.5);
  assert.equal(scene.sceneChange, 1);
  assert.equal(scene.sceneChangeCount, 1);
  assert.deepEqual(scene.sceneChanges[0], { fromSample: 0, toSample: 1, atSec: 1, delta: 1 });
  assert.deepEqual(calculateSceneChanges([], [], 0.5), { sceneChange: 0, sceneChangeCount: 0, sceneChanges: [] });
});

test('frame metrics reject invalid buffers and dimensions without leaking paths', () => {
  assert.throws(() => measureFrame(Buffer.alloc(3)), { code: 'INVALID_FRAME_BYTES' });
  assert.throws(() => measureFrame(Buffer.alloc(WIDTH * HEIGHT * 3), 2, 2), { code: 'INVALID_FRAME_BYTES' });
  assert.throws(() => measureFrame(Buffer.alloc(WIDTH * HEIGHT * 3), WIDTH + 1, HEIGHT), { code: 'INVALID_FRAME_BYTES' });
  assert.throws(() => calculateSceneChanges([{ signature: [0] }, { signature: [] }]), { code: 'INVALID_METRICS' });
});