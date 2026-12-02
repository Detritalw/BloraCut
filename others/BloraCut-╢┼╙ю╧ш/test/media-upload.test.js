import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMediaService } from '../src/core/media.js';
import { createMediaImporter } from '../src/core/media/upload.js';

test('media importer validates its byte limit and request stream before creating storage', async () => {
  for (const maxBytes of [0, -1, 1.5, Infinity]) {
    assert.throws(() => createMediaImporter({ root: '/tmp/media', maxBytes, probe() {}, types: new Map() }), /maxBytes/);
  }
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-media-input-'));
  try {
    for (const probeTimeoutMs of [0, -1, 1.5, Infinity]) {
      assert.throws(() => createMediaService({ root: path.join(directory, 'other'), probeTimeoutMs }), /probeTimeoutMs/);
    }
    const media = createMediaService({ root: path.join(directory, 'media') });
    await assert.rejects(media.importStream({ request: {}, filename: 'clip.mp4' }), { code: 'INVALID_UPLOAD_STREAM' });
    await assert.rejects(readdir(path.join(directory, 'media')), { code: 'ENOENT' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('media importer rejects non-binary chunks and removes partial output', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-media-chunk-'));
  const mediaRoot = path.join(directory, 'media');
  const media = createMediaService({ root: mediaRoot });
  try {
    await assert.rejects(media.importStream({ request: (async function* () { yield 'not bytes'; })(), filename: 'clip.mp4' }), { code: 'INVALID_UPLOAD_STREAM' });
    assert.deepEqual(await readdir(mediaRoot), []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('media importer drains oversized request bodies before reporting the size error', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-media-drain-'));
  const mediaRoot = path.join(directory, 'media');
  let chunksConsumed = 0;
  const request = (async function* () {
    yield Buffer.alloc(4);
    chunksConsumed += 1;
    yield Buffer.alloc(4);
    chunksConsumed += 1;
    yield Buffer.alloc(4);
    chunksConsumed += 1;
  }());
  try {
    const media = createMediaService({ root: mediaRoot, maxBytes: 6 });
    await assert.rejects(media.importStream({ request, filename: 'large.mp4' }), { code: 'UPLOAD_TOO_LARGE', status: 413 });
    assert.equal(chunksConsumed, 3);
    assert.deepEqual(await readdir(mediaRoot), []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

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

test('media service refuses symlinks that point outside managed storage', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-media-symlink-'));
  const mediaRoot = path.join(directory, 'media');
  const outsidePath = path.join(directory, 'outside.mp4');
  const linkPath = path.join(mediaRoot, 'ast_1234.mp4');
  await mkdir(mediaRoot);
  await writeFile(outsidePath, 'outside');
  await symlink(outsidePath, linkPath);
  try {
    const media = createMediaService({ root: mediaRoot });
    await assert.rejects(media.openAsset('ast_1234.mp4'), { code: 'ASSET_FILE_NOT_FOUND' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('media removal ignores filenames outside the managed storage contract', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-media-remove-'));
  const mediaRoot = path.join(directory, 'media');
  await mkdir(mediaRoot);
  const unrelatedPath = path.join(mediaRoot, 'notes.txt');
  await writeFile(unrelatedPath, 'keep');
  try {
    const media = createMediaService({ root: mediaRoot });
    await media.removeAsset('notes.txt');
    await media.removeAsset('../notes.txt');
    assert.deepEqual(await readdir(mediaRoot), ['notes.txt']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
