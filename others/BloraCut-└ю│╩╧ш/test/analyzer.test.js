import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAnalyzer } from '../src/core/analyzer.js';
import { ffmpegSkip } from './helpers/ffmpeg.js';
import { generateAnalyzerVideo, importAnalyzerVideo, withAnalyzerWorkspace } from './helpers/analyzer.js';

test('analyzer validates duration limits during construction', () => {
  for (const maxDurationSec of [0, -1, Infinity, 3600.1]) {
    assert.throws(() => createAnalyzer({ maxDurationSec }), /maxDurationSec/);
  }
  assert.doesNotThrow(() => createAnalyzer({ maxDurationSec: 3600 }));
});

test('analyzer uses deterministic bounded sample times and returns measured limitations', { skip: ffmpegSkip }, async () => {
  await withAnalyzerWorkspace(async ({ root, mediaRoot }) => {
    const source = generateAnalyzerVideo(root, 'bright.mp4', 'white');
    const { asset } = await importAnalyzerVideo({ source, mediaRoot });
    const analyzer = createAnalyzer({ mediaRoot });
    const result = await analyzer.analyze({ asset });
    assert.equal(result.schemaVersion, 1);
    assert.equal(result.sampleCount, 3);
    assert.deepEqual(result.sampleTimesSec, [0, 1, 2]);
    assert.ok(result.metrics.brightness > 0.97 && result.metrics.brightness <= 1);
    assert.equal(result.metrics.saturation, 0);
    assert.deepEqual(Object.keys(result.metrics), ['brightness', 'saturation', 'contrast', 'temperature', 'sharpness', 'noise', 'sceneChange']);
    assert.equal(result.recommendation.actionable, true);
    assert.equal(result.recommendation.structuredEffect.type, 'brightnessContrast');
    assert.equal(result.recommendation.structuredEffects.every((effect) => effect.keyframes.length === 0), true);
    assert.equal(result.limits, undefined);
    assert.ok(result.limitations.length >= 3);
    assert.equal(JSON.stringify(result).includes(mediaRoot), false);
    assert.equal((await analyzer.analyze({ asset })).metrics.brightness, result.metrics.brightness);
    await assert.rejects(analyzer.analyze({ asset: { ...asset, kind: 'audio' } }), { code: 'UNSUPPORTED_ASSET' });
    await assert.rejects(analyzer.analyze({ asset: { ...asset, durationSec: 3601 } }), { code: 'UNSUPPORTED_ASSET' });
  });
});

test('sampled analyzer differentiates dark, bright, saturated and cast synthetic videos', { skip: ffmpegSkip }, async () => {
  await withAnalyzerWorkspace(async ({ root, mediaRoot }) => {
    const analyzer = createAnalyzer({ mediaRoot });
    const outputs = {};
    for (const color of ['black', 'white', 'red', 'blue', 'gray']) {
      const source = generateAnalyzerVideo(root, `${color}.mp4`, color);
      const { asset } = await importAnalyzerVideo({ source, mediaRoot });
      outputs[color] = await analyzer.analyze({ asset });
      assert.equal(outputs[color].sampleCount <= 5, true);
      assert.equal(outputs[color].frameSize.width, 160);
      assert.equal(outputs[color].frameSize.height, 90);
      assert.equal(outputs[color].validation.complete, true);
      assert.ok(outputs[color].metrics.sceneChange <= 1);
    }
    assert.ok(outputs.black.metrics.brightness < outputs.gray.metrics.brightness);
    assert.ok(outputs.gray.metrics.brightness < outputs.white.metrics.brightness);
    assert.ok(outputs.red.metrics.saturation > outputs.gray.metrics.saturation);
    assert.ok(outputs.red.metrics.temperature > outputs.blue.metrics.temperature);
  });
});

test('corrupt or undecodable media fails without leaking storage paths', { skip: ffmpegSkip }, async () => {
  await withAnalyzerWorkspace(async ({ root, mediaRoot }) => {
    const source = generateAnalyzerVideo(root, 'valid.mp4', 'gray');
    const { asset } = await importAnalyzerVideo({ source, mediaRoot });
    await writeFile(path.join(mediaRoot, asset.storageName), Buffer.from('not a video'));
    const analyzer = createAnalyzer({ mediaRoot });
    await assert.rejects(analyzer.analyze({ asset }), (error) => {
      assert.equal(error.code, 'ANALYSIS_FAILED');
      assert.doesNotMatch(error.message, /media|private|storage|not a video/);
      return true;
    });
  });
});

test('analyzer cancellation stops an active ffmpeg process', { skip: ffmpegSkip }, async () => {
  await withAnalyzerWorkspace(async ({ root, mediaRoot }) => {
    const source = generateAnalyzerVideo(root, 'source.mp4', 'red');
    const { asset } = await importAnalyzerVideo({ source, mediaRoot });
    const controller = new AbortController();
    const analyzer = createAnalyzer({ mediaRoot, timeoutMs: 10_000 });
    const promise = analyzer.analyze({ asset, signal: controller.signal });
    controller.abort();
    await assert.rejects(promise, { code: 'ANALYSIS_CANCELLED' });
  });
});