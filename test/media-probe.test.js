import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMediaService } from '../src/core/media.js';
import { ffmpegSkip } from './helpers/ffmpeg.js';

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
