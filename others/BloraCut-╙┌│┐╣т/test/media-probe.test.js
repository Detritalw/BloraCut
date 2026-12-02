import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createMediaService } from '../src/core/media.js';
import { normalizeProbeResult, probeMedia } from '../src/core/media/probe.js';
import { ffmpegSkip } from './helpers/ffmpeg.js';

test('probe reports a timeout distinctly from an invalid media file', async () => {
  const spawnProcess = () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {
      setImmediate(() => child.emit('close', null, 'SIGKILL'));
      return true;
    };
    return child;
  };

  await assert.rejects(probeMedia('/media/input.mp4', { ffprobe: 'ffprobe', timeoutMs: 5, spawnProcess }), { code: 'MEDIA_PROBE_TIMEOUT', status: 408 });
});

test('probe validates resource limits and maps synchronous spawn failures', async () => {
  for (const timeoutMs of [0, -1, 1.5, Infinity]) {
    await assert.rejects(probeMedia('/media/input.mp4', { ffprobe: 'ffprobe', timeoutMs }), /timeoutMs/);
  }
  for (const maxOutputBytes of [0, -1, 1.5, Infinity]) {
    await assert.rejects(probeMedia('/media/input.mp4', { ffprobe: 'ffprobe', timeoutMs: 10, maxOutputBytes }), /maxOutputBytes/);
  }
  await assert.rejects(probeMedia('/media/input.mp4', {
    ffprobe: 'ffprobe', timeoutMs: 10, spawnProcess() { throw new Error('spawn failed'); },
  }), { code: 'MEDIA_PROBE_START_FAILED', status: 503 });
});

test('probe normalization rejects malformed metadata and normalizes numeric audio fields', () => {
  for (const result of [null, [], {}, { format: {}, streams: {} }, { format: { duration: 2 }, streams: [null] },
    { format: { duration: null }, streams: [{ codec_type: 'video' }] },
    { format: { duration: 2, format_name: {} }, streams: [{ codec_type: 'video' }] },
    { format: { duration: ' ' }, streams: [{ codec_type: 'video' }] },
    { format: { duration: 2 }, streams: [{ codec_type: 'video', width: -1 }] },
    { format: { duration: 2 }, streams: [{ codec_type: 'video', r_frame_rate: 42 }] },
    { format: { duration: 2 }, streams: [{ codec_type: 'audio', sample_rate: 'invalid' }] }]) {
    assert.throws(() => normalizeProbeResult(result), { code: 'MEDIA_PROBE_FAILED', status: 422 });
  }
  assert.deepEqual(normalizeProbeResult({
    format: { duration: '2.5', format_name: 'mov,mp4' },
    streams: [{ codec_type: 'audio', sample_rate: '48000', channels: 2 }],
  }), {
    durationSec: 2.5,
    format: 'mov,mp4',
    streams: [{ kind: 'audio', codec: null, sampleRate: 48000, channels: 2 }],
  });
});

test('probe maps asynchronous process errors and clears its timeout', async () => {
  const spawnProcess = () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => true;
    setImmediate(() => child.emit('error', new Error('spawn /private/bin/ffprobe failed')));
    return child;
  };

  await assert.rejects(probeMedia('/media/input.mp4', { ffprobe: 'ffprobe', timeoutMs: 1000, spawnProcess }), (error) => {
    assert.equal(error.code, 'MEDIA_PROBE_START_FAILED');
    assert.equal(error.status, 503);
    assert.doesNotMatch(error.message, /private|ffprobe/);
    return true;
  });
});

test('probe failure does not expose process stderr', async () => {
  const spawnProcess = () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => true;
    setImmediate(() => {
      child.stderr.write('failed reading /private/media/secret.mp4');
      child.emit('close', 1, null);
    });
    return child;
  };

  await assert.rejects(probeMedia('/private/media/secret.mp4', { ffprobe: 'ffprobe', timeoutMs: 1000, spawnProcess }), (error) => {
    assert.equal(error.code, 'MEDIA_PROBE_FAILED');
    assert.doesNotMatch(error.message, /private|secret/);
    return true;
  });
});

test('probe enforces output limits in bytes for multibyte output', async () => {
  const spawnProcess = () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => true;
    setImmediate(() => {
      child.stdout.end(Buffer.from('界'));
      child.emit('close', 0, null);
    });
    return child;
  };

  await assert.rejects(probeMedia('/media/input.mp4', { ffprobe: 'ffprobe', timeoutMs: 100, maxOutputBytes: 2, spawnProcess }), { code: 'MEDIA_PROBE_OUTPUT_LIMIT' });
});

test('probe enforces byte limit when UTF-8 output is split across chunks', async () => {
  let killed = false;
  const spawnProcess = () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => { killed = true; return true; };
    setImmediate(() => {
      child.stdout.write(Buffer.from([0xe7]));
      child.stdout.write(Buffer.from([0x95, 0x8c]));
      child.emit('close', 0, null);
    });
    return child;
  };

  await assert.rejects(probeMedia('/media/input.mp4', { ffprobe: 'ffprobe', timeoutMs: 100, maxOutputBytes: 2, spawnProcess }), { code: 'MEDIA_PROBE_OUTPUT_LIMIT' });
  assert.equal(killed, true);
});

test('probe rejects corrupted and oversized inputs without retaining files', { skip: ffmpegSkip }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-probe-'));
  const media = createMediaService({ root: path.join(directory, 'media'), maxBytes: 1024, ffprobe: process.env.FFPROBE_PATH ?? 'ffprobe' });
  try {
    await assert.rejects(media.importStream({ request: (async function* () { yield Buffer.from('not a video'); })(), filename: 'bad.mp4' }), { code: 'MEDIA_PROBE_FAILED' });
    assert.deepEqual(await readdir(path.join(directory, 'media')), []);
    await assert.rejects(media.importStream({ request: (async function* () { yield Buffer.alloc(2048); })(), filename: 'large.mp4' }), { code: 'UPLOAD_TOO_LARGE' });
    assert.deepEqual(await readdir(path.join(directory, 'media')), []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
