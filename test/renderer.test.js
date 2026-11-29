import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, copyFile, readdir, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createMediaService } from '../src/core/media.js';
import { createProjectStore } from '../src/core/projects.js';
import { createRenderer } from '../src/core/renderer.js';
import { createApp } from '../src/api/app.js';

async function makeWorkspace(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-render-'));
  const mediaRoot = path.join(root, 'media');
  const renderRoot = path.join(root, 'renders');
  await mkdir(mediaRoot, { recursive: true });
  const sample = path.join(mediaRoot, 'synthetic.mp4');
  const generated = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=12', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', sample], { timeout: 20_000 });
  if (generated.status !== 0) throw new Error(`Unable to create synthetic fixture: ${generated.stderr}`);
  try { await run({ root, mediaRoot, renderRoot, sample }); }
  finally { await rm(root, { recursive: true, force: true }); }
}

async function makeProject(mediaRoot) {
  const store = createProjectStore({ filePath: path.join(mediaRoot, '..', 'projects.json') });
  await store.ready();
  const project = await store.create({ name: 'synthetic render' });
  const service = createMediaService({ root: mediaRoot });
  const stats = await stat(path.join(mediaRoot, 'synthetic.mp4'));
  const storageName = `ast_${randomUUID()}.mp4`;
  await copyFile(path.join(mediaRoot, 'synthetic.mp4'), path.join(mediaRoot, storageName));
  const { durationSec, streams, format } = await service.inspectFile(path.join(mediaRoot, storageName));
  const asset = await store.addImportedAsset(project.projectId, { assetId: path.basename(storageName, '.mp4'), kind: 'video', displayName: 'synthetic.mp4', status: 'ready', durationSec, streams, format, byteSize: stats.size, mimeType: 'video/mp4', storageName });
  const trackProject = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
  const clipProject = await store.applyOperation(project.projectId, 1, { op: 'clip.add', trackId: trackProject.project.timeline.tracks[0].trackId, assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0 });
  return { store, project: clipProject.project, trackId: clipProject.project.timeline.tracks[0].trackId };
}

test('renders a synthetic single-track A/V sequence and verifies output streams/duration', async () => {
  await makeWorkspace(async ({ mediaRoot, renderRoot }) => {
    const renderer = createRenderer({ mediaRoot, outputRoot: renderRoot, timeoutMs: 30_000 });
    const { project, trackId } = await makeProject(mediaRoot);
    const output = await renderer.render({ jobId: 'job-test', project, trackId });
    assert.equal(output.status, 'completed');
    assert.ok(output.durationSec >= 1.8 && output.durationSec <= 2.2);
    assert.equal(output.streams.some((stream) => stream.kind === 'video'), true);
    assert.equal(output.streams.some((stream) => stream.kind === 'audio'), true);
    assert.equal(output.renderer, 'ffmpeg-poc');
    assert.equal((await readdir(renderRoot)).includes(output.filename), true);
  });
});

test('rejects a timeline gap and does not create a renderer output', async () => {
  await makeWorkspace(async ({ mediaRoot, renderRoot }) => {
    const renderer = createRenderer({ mediaRoot, outputRoot: renderRoot, timeoutMs: 30_000 });
    const { project, trackId } = await makeProject(mediaRoot);
    project.timeline.tracks[0].clips[0].timelineStartSec = 1;
    await assert.rejects(renderer.render({ jobId: 'job-gap', project, trackId }), { code: 'UNSUPPORTED_SEQUENCE' });
    await assert.rejects(readdir(renderRoot));
  });
});

test('rejects renderer inputs with effects, speed changes or source ranges beyond asset duration', async () => {
  await makeWorkspace(async ({ mediaRoot, renderRoot }) => {
    const renderer = createRenderer({ mediaRoot, outputRoot: renderRoot });
    const { project, trackId } = await makeProject(mediaRoot);
    project.timeline.tracks[0].clips[0].effects = [{ type: 'blur' }];
    await assert.rejects(renderer.render({ jobId: 'job-effect', project, trackId }), { code: 'UNSUPPORTED_SEQUENCE' });
    project.timeline.tracks[0].clips[0].effects = [];
    project.timeline.tracks[0].clips[0].speed = { type: 'constant', rate: 2 };
    await assert.rejects(renderer.render({ jobId: 'job-speed', project, trackId }), { code: 'UNSUPPORTED_SEQUENCE' });
    project.timeline.tracks[0].clips[0].speed = { type: 'constant', rate: 1 };
    project.timeline.tracks[0].clips[0].sourceOutSec = 5;
    await assert.rejects(renderer.render({ jobId: 'job-range', project, trackId }), { code: 'SOURCE_RANGE_EXCEEDED' });
    await assert.rejects(readdir(renderRoot));
  });
});

test('unified render Job binds revision and exposes completed artifact via download route', async () => {
  await makeWorkspace(async ({ root, mediaRoot, renderRoot }) => {
    const projects = createProjectStore({ filePath: path.join(root, 'projects.json') });
    await projects.ready();
    const project = await projects.create({ name: 'api render' });
    const media = createMediaService({ root: mediaRoot });
    const storageName = `ast_${randomUUID()}.mp4`;
    await copyFile(path.join(mediaRoot, 'synthetic.mp4'), path.join(mediaRoot, storageName));
    const { durationSec, streams, format } = await media.inspectFile(path.join(mediaRoot, storageName));
    const asset = await projects.addImportedAsset(project.projectId, { assetId: path.basename(storageName, '.mp4'), kind: 'video', displayName: 'synthetic.mp4', status: 'ready', durationSec, streams, format, byteSize: (await stat(path.join(mediaRoot, storageName))).size, mimeType: 'video/mp4', storageName });
    const track = await projects.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
    const { project: withClip } = await projects.applyOperation(project.projectId, 1, { op: 'clip.add', trackId: track.project.timeline.tracks[0].trackId, assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0 });
    const app = createApp({ projects, media, renderer: createRenderer({ mediaRoot, outputRoot: renderRoot, timeoutMs: 30_000 }) });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${app.address().port}`;
    try {
      const response = await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectId: withClip.projectId, revision: withClip.revision, trackId: withClip.timeline.tracks[0].trackId, kind: 'render' }) });
      assert.equal(response.status, 202);
      const { job } = await response.json();
      let resultJob;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        resultJob = projects.getJob(job.jobId);
        if (['completed', 'failed'].includes(resultJob.status)) break;
      }
      assert.equal(resultJob.status, 'completed', resultJob.error ?? 'render did not finish');
      const events = await fetch(`${base}/api/jobs/${job.jobId}/events`, { headers: { 'last-event-id': '1' } });
      assert.match(await events.text(), /event: completed/);
      const download = await fetch(`${base}/api/jobs/${job.jobId}/result`);
      assert.equal(download.status, 200);
      assert.match(download.headers.get('content-type'), /video\/mp4/);
      assert.ok((await download.arrayBuffer()).byteLength > 1000);
    } finally { await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve())); }
  });
});
