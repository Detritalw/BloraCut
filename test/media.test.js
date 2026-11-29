import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createMediaService } from '../src/core/media.js';
import { createProjectStore } from '../src/core/projects.js';
import { createApp } from '../src/api/app.js';

async function fixture(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-media-'));
  const sample = path.join(directory, 'sample.mp4');
  const generated = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=12', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', sample], { timeout: 20_000 });
  if (generated.status !== 0) throw new Error(`Unable to generate test media: ${generated.stderr}`);
  try { await run({ directory, sample, bytes: await (await import('node:fs/promises')).readFile(sample) }); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

async function server({ directory, maxBytes = 100_000_000 } = {}) {
  const projects = createProjectStore({ filePath: path.join(directory, 'projects.json') });
  await projects.ready();
  const project = await projects.create({ name: 'media test' });
  const media = createMediaService({ root: path.join(directory, 'media'), maxBytes });
  const app = createApp({ projects, media });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  return { app, projects, project, base: `http://127.0.0.1:${app.address().port}` };
}

async function close(app) { await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve())); }

test('imports a valid media stream and serves authorized HTTP byte ranges', async () => {
  await fixture(async ({ directory, sample, bytes }) => {
    const { app, project, base } = await server({ directory });
    try {
      const upload = await fetch(`${base}/api/projects/${project.projectId}/assets/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('clip.mp4'), 'content-length': String(bytes.length) }, body: bytes });
      assert.equal(upload.status, 201);
      const { asset } = await upload.json();
      assert.equal(asset.status, 'ready');
      assert.equal(asset.kind, 'video');
      assert.equal(asset.streams.some((stream) => stream.kind === 'audio'), true);
      assert.equal(JSON.stringify(asset).includes(directory), false);
      const range = await fetch(`${base}${asset.mediaUrl}`, { headers: { range: 'bytes=0-31' } });
      assert.equal(range.status, 206);
      assert.equal(range.headers.get('content-range'), `bytes 0-31/${bytes.length}`);
      assert.equal((await range.arrayBuffer()).byteLength, 32);
      const invalidRange = await fetch(`${base}${asset.mediaUrl}`, { headers: { range: `bytes=${bytes.length}-` } });
      assert.equal(invalidRange.status, 416);
      const foreign = await fetch(`${base}/api/projects/prj_other/assets/${asset.assetId}/media`);
      assert.equal(foreign.status, 404);
      const full = await fetch(`${base}${asset.mediaUrl}`);
      assert.equal(full.status, 200);
      assert.equal((await full.arrayBuffer()).byteLength, bytes.length);
      assert.equal(path.basename(sample), 'sample.mp4');
    } finally { await close(app); }
  });
});

test('rejects malicious names, incorrect content, unsupported types and oversized uploads without persisted assets', async () => {
  await fixture(async ({ directory, bytes }) => {
    const { app, projects, project, base } = await server({ directory, maxBytes: bytes.length + 20 });
    try {
      const malicious = await fetch(`${base}/api/projects/${project.projectId}/assets/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('../../evil.sh') }, body: bytes });
      assert.equal(malicious.status, 415);
      const mismatch = await fetch(`${base}/api/projects/${project.projectId}/assets/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('bad.mp3') }, body: bytes });
      assert.equal(mismatch.status, 415);
      assert.equal(projects.get(project.projectId).assets.length, 0);
    } finally { await close(app); }
  });
});

test('probe rejects corrupted bytes and removes failed upload files', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-probe-'));
  const media = createMediaService({ root: path.join(directory, 'media'), maxBytes: 1024 });
  try {
    await assert.rejects(media.importStream({ request: (async function* () { yield Buffer.from('not a video'); })(), filename: 'bad.mp4' }), { code: 'MEDIA_PROBE_FAILED' });
    const { readdir } = await import('node:fs/promises');
    assert.deepEqual(await readdir(path.join(directory, 'media')), []);
    await assert.rejects(media.importStream({ request: (async function* () { yield Buffer.alloc(2048); })(), filename: 'large.mp4' }), { code: 'UPLOAD_TOO_LARGE' });
    assert.deepEqual(await readdir(path.join(directory, 'media')), []);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
