import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnalyzer } from '../src/core/analyzer.js';
import { measureFrame } from '../src/core/analyzer/metrics.js';
import { HEIGHT, WIDTH } from '../src/core/analyzer/contract.js';

function frame(red, green, blue) {
  const buffer = Buffer.alloc(WIDTH * HEIGHT * 3);
  for (let offset = 0; offset < buffer.length; offset += 3) {
    buffer[offset] = red;
    buffer[offset + 1] = green;
    buffer[offset + 2] = blue;
  }
  return measureFrame(buffer);
}

const asset = { kind: 'video', storageName: 'ast_video.mp4', durationSec: 3, frameRate: '2/1' };
const media = { async openAsset() { return { filePath: '/virtual/media/ast_video.mp4', handle: { async close() {} } }; } };

function setup({ frames = [frame(0, 0, 0), frame(255, 255, 255), frame(0, 0, 0), frame(255, 255, 255), frame(0, 0, 0)], thresholds, calls } = {}) {
  return createAnalyzer({
    media,
    thresholds,
    extractFrames: async (filePath, indexes, signal) => {
      calls?.push({ filePath, indexes, aborted: signal?.aborted });
      return frames;
    },
  });
}

test('analyzer orchestration returns versioned metrics, scene changes and structured recommendation', async () => {
  const calls = [];
  const analyzer = setup({ calls, thresholds: { lowBrightness: 0.6, highBrightness: 0.9 } });
  const result = await analyzer.analyze({ asset });
  assert.deepEqual(calls, [{ filePath: '/virtual/media/ast_video.mp4', indexes: [1, 2, 3, 4, 5], aborted: undefined }]);
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.methodVersion, 'rgb24-sampled-v1');
  assert.equal(result.sampleCount, 5);
  assert.deepEqual(result.sampleTimesSec, [0.5, 1, 1.5, 2, 2.5]);
  assert.equal(result.samplingFrameRate, 2);
  assert.equal(result.frameSize.width, 160);
  assert.deepEqual(Object.keys(result.metrics), ['brightness', 'saturation', 'contrast', 'temperature', 'sharpness', 'noise', 'sceneChange']);
  assert.equal(result.metrics.sceneChange, 1);
  assert.equal(result.sceneChangeCount, 4);
  assert.equal(result.validation.complete, true);
  assert.equal(result.recommendation.actionable, true);
  assert.equal(result.recommendation.presetId, 'low-light-lift');
  assert.equal(result.recommendation.structuredEffect.type, 'brightnessContrast');
  assert.ok(result.analysisBudget.estimatedDurationSec.length > 0);
  assert.equal(JSON.stringify(result).includes('/virtual'), false);
  assert.equal(JSON.stringify(result).includes('ffmpeg'), false);
});

test('analyzer rejects unsupported assets and cancellation before extraction', async () => {
  const calls = [];
  const analyzer = setup({ calls });
  for (const invalid of [
    { ...asset, kind: 'audio' },
    { ...asset, storageName: undefined },
    { ...asset, durationSec: 0 },
    { ...asset, durationSec: 3601 },
  ]) {
    await assert.rejects(analyzer.analyze({ asset: invalid }), { code: 'UNSUPPORTED_ASSET', status: 415 });
  }
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(analyzer.analyze({ asset, signal: controller.signal }), { code: 'ANALYSIS_CANCELLED' });
  assert.equal(calls.length, 0);
});

test('analyzer maps unavailable media and incomplete samples without leaking paths', async () => {
  const unavailable = createAnalyzer({
    media: { async openAsset() { throw Object.assign(new Error('missing /private/media'), { status: 404 }); } },
    extractFrames: async () => [],
  });
  await assert.rejects(unavailable.analyze({ asset }), (error) => {
    assert.equal(error.code, 'ASSET_UNAVAILABLE');
    assert.doesNotMatch(error.message, /private|missing/);
    return true;
  });
  const incomplete = setup({ frames: [frame(0, 0, 0)] });
  await assert.rejects(incomplete.analyze({ asset }), { code: 'INCOMPLETE_SAMPLES' });
});

test('analyzer validates configurable thresholds at construction', () => {
  assert.throws(() => setup({ thresholds: { lowBrightness: 1.2 } }), /lowBrightness/);
  assert.throws(() => createAnalyzer({ media, extractFrames: async () => [], maxDurationSec: 0 }), /maxDurationSec/);
});