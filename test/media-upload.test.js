import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMediaService } from '../src/core/media.js';

test('media upload removes partial files when probing rejects invalid bytes', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-media-cleanup-'));
  const media = createMediaService({ root: path.join(directory, 'media') });
  assert.equal(media.supportsFilename('clip.mp4'), true);
  assert.equal(media.supportsFilename('clip.exe'), false);
  try {
    await assert.rejects(media.importStream({ request: (async function* () { yield Buffer.from('not media'); })(), filename: 'broken.mp4' }), { code: 'MEDIA_PROBE_FAILED' });
    assert.deepEqual(await readdir(path.join(directory, 'media')), []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
