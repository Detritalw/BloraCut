import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ffmpegSkip } from './helpers/ffmpeg.js';
import { withMediaFixture } from './helpers/media-file-fixture.js';
import { withMediaServer } from './helpers/media-server.js';

test('imports a valid media stream and serves authorized HTTP byte ranges', { skip: ffmpegSkip }, async () => {
  await withMediaFixture(async ({ directory, sample, bytes }) => {
    await withMediaServer({ directory }, async ({ app, project, base }) => {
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
      const head = await fetch(`${base}${asset.mediaUrl}`, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(Number(head.headers.get('content-length')), bytes.length);
      assert.equal((await head.arrayBuffer()).byteLength, 0);
      const invalidRange = await fetch(`${base}${asset.mediaUrl}`, { headers: { range: `bytes=${bytes.length}-` } });
      assert.equal(invalidRange.status, 416);
      const overflowingRange = await fetch(`${base}${asset.mediaUrl}`, { headers: { range: 'bytes=999999999999999999999999999-' } });
      assert.equal(overflowingRange.status, 416);
      const foreign = await fetch(`${base}/api/projects/prj_other/assets/${asset.assetId}/media`);
      assert.equal(foreign.status, 404);
      const full = await fetch(`${base}${asset.mediaUrl}`);
      assert.equal(full.status, 200);
      assert.equal((await full.arrayBuffer()).byteLength, bytes.length);
      assert.equal(path.basename(sample), 'sample.mp4');
    });
  });
});

test('rejects malicious names without persisting assets', async () => {
  await withMediaFixture(async ({ directory, bytes }) => {
    await withMediaServer({ directory }, async ({ projects, project, base }) => {
      const malicious = await fetch(`${base}/api/projects/${project.projectId}/assets/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('../../evil.sh') }, body: bytes });
      assert.equal(malicious.status, 415);
      assert.equal(projects.get(project.projectId).assets.length, 0);
    });
  }, { withSample: false });
});

test('rejects content that does not match its declared media type', { skip: ffmpegSkip }, async () => {
  await withMediaFixture(async ({ directory, bytes }) => {
    await withMediaServer({ directory }, async ({ projects, project, base }) => {
      const mismatch = await fetch(`${base}/api/projects/${project.projectId}/assets/upload`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('bad.mp3') }, body: bytes });
      assert.equal(mismatch.status, 415);
      assert.equal(projects.get(project.projectId).assets.length, 0);
    });
  });
});
