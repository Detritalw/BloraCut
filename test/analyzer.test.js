import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, stat, copyFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createAnalyzer, measureRgb24 } from '../src/core/analyzer.js';
import { createMediaService } from '../src/core/media.js';

function generateVideo(root, name, color) {
  const filePath = path.join(root, name);
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${color}:size=320x180:rate=2:d=3`, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', filePath], { timeout: 15_000 });
  if (result.status !== 0) throw new Error(`Synthetic video generation failed: ${result.stderr}`);
  return filePath;
}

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

test('analyzer uses deterministic bounded sample times and returns measured limitations', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-analyzer-'));
  try {
    await mkdir(path.join(root, 'media'));
    const source = generateVideo(root, 'bright.mp4', 'white');
    const storageName = `ast_${randomUUID()}.mp4`;
    const stored = path.join(root, 'media', storageName);
    await copyFile(source, stored);
    const metadata = await createMediaService({ root: path.join(root, 'media') }).inspectFile(stored);
    const analyzer = createAnalyzer({ mediaRoot: path.join(root, 'media') });
    const asset = { assetId: path.basename(storageName, '.mp4'), kind: 'video', storageName, durationSec: metadata.durationSec };
    const result = await analyzer.analyze({ asset });
    assert.equal(result.sampleCount, 3);
    assert.deepEqual(result.sampleTimesSec, [0, 1, 2]);
    assert.ok(result.metrics.brightness > 0.97 && result.metrics.brightness <= 1);
    assert.equal(result.metrics.saturation, 0);
    assert.equal(result.recommendation.actionable, true);
    assert.equal(result.limits, undefined);
    assert.ok(result.limitations.length >= 3);
    assert.equal(JSON.stringify(result).includes(path.join(root, 'media')), false);
    assert.equal((await analyzer.analyze({ asset })).metrics.brightness, result.metrics.brightness);
    await assert.rejects(analyzer.analyze({ asset: { ...asset, kind: 'audio' } }), { code: 'UNSUPPORTED_ASSET' });
    await assert.rejects(analyzer.analyze({ asset: { ...asset, durationSec: 3601 } }), { code: 'UNSUPPORTED_ASSET' });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('sampled analyzer differentiates dark, bright and saturated synthetic videos', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-colors-'));
  try {
    const mediaRoot = path.join(root, 'media'); await mkdir(mediaRoot);
    const analyzer = createAnalyzer({ mediaRoot });
    const outputs = {};
    for (const color of ['black', 'white', 'red', 'gray']) {
      const source = generateVideo(root, `${color}.mp4`, color);
      const storageName = `ast_${randomUUID()}.mp4`;
      const stored = path.join(mediaRoot, storageName);
      await copyFile(source, stored);
      const metadata = await createMediaService({ root: mediaRoot }).inspectFile(stored);
      outputs[color] = await analyzer.analyze({ asset: { assetId: path.basename(storageName, '.mp4'), kind: 'video', storageName, durationSec: metadata.durationSec } });
      assert.equal(outputs[color].sampleCount <= 5, true);
      assert.equal(outputs[color].frameSize.width, 160);
      assert.equal(outputs[color].frameSize.height, 90);
      assert.equal(outputs[color].validation.complete, true);
    }
    assert.ok(outputs.black.metrics.brightness < outputs.gray.metrics.brightness);
    assert.ok(outputs.gray.metrics.brightness < outputs.white.metrics.brightness);
    assert.ok(outputs.red.metrics.saturation > outputs.gray.metrics.saturation);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('analyzer cancellation stops an active ffmpeg process', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-cancel-analysis-'));
  try {
    const mediaRoot = path.join(root, 'media'); await mkdir(mediaRoot);
    const source = generateVideo(root, 'source.mp4', 'red');
    const storageName = `ast_${randomUUID()}.mp4`; await copyFile(source, path.join(mediaRoot, storageName));
    const metadata = await createMediaService({ root: mediaRoot }).inspectFile(path.join(mediaRoot, storageName));
    const controller = new AbortController();
    const analyzer = createAnalyzer({ mediaRoot, timeoutMs: 10_000 });
    const promise = analyzer.analyze({ asset: { assetId: path.basename(storageName, '.mp4'), kind: 'video', storageName, durationSec: metadata.durationSec }, signal: controller.signal });
    controller.abort();
    await assert.rejects(promise, { code: 'ANALYSIS_CANCELLED' });
  } finally { await rm(root, { recursive: true, force: true }); }
});
