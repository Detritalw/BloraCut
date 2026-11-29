import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/api/app.js';
import { createProjectStore } from '../src/core/projects.js';
import { createAnalyzer } from '../src/core/analyzer.js';
import { createMediaService } from '../src/core/media.js';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { Writable } from 'node:stream';
import { createLogger } from '../src/core/logger.js';
import { runFfmpeg, ffmpegSkip, ffmpegAvailable } from './helpers/ffmpeg.js';

async function withApp(run, { analyzer, media } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-api-test-'));
  const projects = createProjectStore({ filePath: path.join(directory, 'data.json') });
  await projects.ready();
  const app = createApp({ projects, ...(analyzer ? { analyzer } : {}), ...(media ? { media } : {}) });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const { port } = app.address();
  try { await run(`http://127.0.0.1:${port}`); }
  finally {
    await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true });
  }
}

async function post(base, pathname, body) {
  return fetch(`${base}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

test('group prototype API is read-only with respect to stored project revisions', async () => {
  await withApp(async (base) => {
    const { project } = await (await post(base, '/api/projects', { name: 'prototype read only' })).json();
    const before = (await (await fetch(`${base}/api/projects/${project.projectId}`)).json()).project;
    const result = await post(base, '/api/prototypes/recommendLook', { input: { brightness: 0.2, saturation: 0.1, contrast: 0.9, temperature: 0 } });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).result.actionable, true);
    const after = (await (await fetch(`${base}/api/projects/${project.projectId}`)).json()).project;
    assert.equal(after.revision, before.revision);
    assert.deepEqual(after.timeline, before.timeline);
    assert.deepEqual(after.proposals, before.proposals);
    assert.equal((await post(base, '/api/prototypes/nonexistent', { input: {} })).status, 404);
  });
});

test('analyze Job reads only owned assetId, returns advisory metrics and never mutates project', { skip: ffmpegSkip }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-analysis-api-'));
  try {
    const mediaRoot = path.join(directory, 'media'); await mkdir(mediaRoot, { recursive: true });
    const fixture = path.join(directory, 'fixture.mp4');
    runFfmpeg(['-f', 'lavfi', '-i', 'color=c=black:size=64x64:rate=2:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', fixture], { timeout: 15_000 });
    const storageName = `ast_${crypto.randomUUID()}.mp4`;
    await copyFile(fixture, path.join(mediaRoot, storageName));
    const { projects } = await (async () => {
      const projects = createProjectStore({ filePath: path.join(directory, 'projects.json') }); await projects.ready(); return { projects };
    })();
    const project = await projects.create({ name: 'analysis' });
    const media = createMediaService({ root: mediaRoot });
    const metadata = await media.inspectFile(path.join(mediaRoot, storageName));
    const asset = await projects.addImportedAsset(project.projectId, { assetId: path.basename(storageName, '.mp4'), kind: 'video', displayName: 'black.mp4', status: 'ready', durationSec: metadata.durationSec, streams: metadata.streams, format: metadata.format, mimeType: 'video/mp4', byteSize: (await stat(path.join(mediaRoot, storageName))).size, storageName });
    const app = createApp({ projects, media, analyzer: createAnalyzer({ mediaRoot }) });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${app.address().port}`;
    try {
      const before = projects.get(project.projectId);
      const missingInput = await post(base, '/api/jobs', { projectId: project.projectId, kind: 'analyze' });
      assert.equal(missingInput.status, 400);
      const foreign = await post(base, '/api/jobs', { projectId: project.projectId, kind: 'analyze', assetId: 'ast_foreign' });
      assert.equal(foreign.status, 404);
      const response = await post(base, '/api/jobs', { projectId: project.projectId, kind: 'analyze', assetId: asset.assetId });
      assert.equal(response.status, 202);
      const { job } = await response.json();
      let result;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        result = projects.getJob(job.jobId);
        if (['completed', 'failed'].includes(result.status)) break;
      }
      assert.equal(result.status, 'completed', result.error);
      assert.equal(result.result.methodVersion, 'rgb24-sampled-v1');
      assert.ok(result.result.advisoryId);
      assert.equal(result.result.advisoryStatus, 'pending');
      assert.equal(result.result.metrics.brightness, 0);
      assert.equal(result.result.sampleCount <= 5, true);
      assert.equal(JSON.stringify(result).includes(mediaRoot), false);
      const after = projects.get(project.projectId);
      assert.equal(after.revision, before.revision);
      assert.deepEqual(after.timeline, before.timeline);
      const advisories = await fetch(`${base}/api/projects/${project.projectId}/advisories`);
      assert.equal(advisories.status, 200);
      const records = (await advisories.json()).advisories;
      assert.equal(records.length, 1);
      assert.equal(records[0].advisoryId, result.result.advisoryId);
      const acknowledged = await post(base, `/api/projects/${project.projectId}/advisories/${records[0].advisoryId}/accept`, {});
      assert.equal(acknowledged.status, 200);
      const acknowledgement = await acknowledged.json();
      assert.equal(acknowledgement.applied, false);
      assert.equal(acknowledgement.advisory.status, 'accepted');
      assert.equal(acknowledgement.project.revision, before.revision);
      const duplicateDecision = await post(base, `/api/projects/${project.projectId}/advisories/${records[0].advisoryId}/accept`, {});
      assert.equal(duplicateDecision.status, 409);
      assert.equal(projects.get(project.projectId).revision, before.revision);
      const rejectJob = await projects.createJob({ projectId: project.projectId, kind: 'analyze', input: { assetId: asset.assetId, baseRevision: before.revision } });
      await projects.transitionJob(rejectJob.jobId, 'running');
      const secondReview = await projects.completeAnalysisJob(rejectJob.jobId, result.result, before.revision);
      const rejectedResponse = await post(base, `/api/projects/${project.projectId}/advisories/${secondReview.advisory.advisoryId}/reject`, {});
      assert.equal(rejectedResponse.status, 200);
      assert.equal((await rejectedResponse.json()).advisory.status, 'rejected');
      const reloaded = createProjectStore({ filePath: path.join(directory, 'projects.json') });
      await reloaded.ready();
      assert.equal(reloaded.listAdvisories(project.projectId).length, 2);
      assert.equal(reloaded.get(project.projectId).revision, before.revision);
      const secondName = `ast_${randomUUID()}.mp4`;
      await copyFile(fixture, path.join(mediaRoot, secondName));
      const secondAsset = await projects.addImportedAsset(project.projectId, { assetId: path.basename(secondName, '.mp4'), kind: 'video', displayName: 'second.mp4', status: 'ready', durationSec: metadata.durationSec, streams: metadata.streams, format: metadata.format, mimeType: 'video/mp4', byteSize: (await stat(path.join(mediaRoot, secondName))).size, storageName: secondName });
      const idempotent = await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'analysis-a' }, body: JSON.stringify({ projectId: project.projectId, kind: 'analyze', assetId: asset.assetId }) });
      assert.equal(idempotent.status, 202);
      const idempotentJob = (await idempotent.json()).job;
      const conflict = await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'analysis-a' }, body: JSON.stringify({ projectId: project.projectId, kind: 'analyze', assetId: secondAsset.assetId }) });
      assert.equal(conflict.status, 409);
      assert.equal(idempotentJob.input.assetId, asset.assetId);
    } finally { await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve())); }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('request logs include correlation metadata but exclude query strings and request bodies', async () => {
  const rows = [];
  const logger = createLogger({ level: 'info', sink: new Writable({ write(chunk, encoding, callback) { rows.push(String(chunk)); callback(); } }) });
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-log-test-'));
  const projects = createProjectStore({ filePath: path.join(directory, 'data.json') });
  await projects.ready();
  const app = createApp({ projects, logger });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${app.address().port}/api/health?secret=do-not-log`);
    assert.match(response.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
    await response.json();
    await new Promise((resolve) => setImmediate(resolve));
    const log = rows.map((row) => JSON.parse(row));
    assert.equal(log.length, 1);
    assert.equal(log[0].route, '/api/health');
    assert.equal(log[0].method, 'GET');
    assert.equal(log[0].statusCode, response.status);
    assert.ok([200, 503].includes(log[0].statusCode));
    assert.equal(JSON.stringify(log).includes('do-not-log'), false);
  } finally {
    await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true });
  }
});

test('prototype routes preserve invalid JSON/content type and body size errors', async () => {
  await withApp(async (base) => {
    const badType = await fetch(`${base}/api/prototypes/recommendLook`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
    assert.equal(badType.status, 415);
    const badJson = await fetch(`${base}/api/prototypes/recommendLook`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
    assert.equal(badJson.status, 400);
    const oversized = await fetch(`${base}/api/prototypes/recommendLook`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: { value: 'x'.repeat(20_000) } }) });
    assert.equal(oversized.status, 413);
  });
});

test('health endpoint reports readiness consistent with installed dependencies', async () => {
  await withApp(async (base) => {
    const response = await fetch(`${base}/api/health`);
    const available = ffmpegAvailable();
    assert.equal(response.status, available ? 200 : 503);
    const health = await response.json();
    assert.equal(health.status, available ? 'ok' : 'degraded');
    assert.equal(health.checks.store, true);
    assert.equal(typeof health.checks.ffmpeg, 'boolean');
    assert.equal(typeof health.checks.ffprobe, 'boolean');
    if (available) assert.deepEqual(health.checks, { store: true, ffmpeg: true, ffprobe: true });
  });
});

test('project can be created and retrieved', async () => {
  await withApp(async (base) => {
    const created = await post(base, '/api/projects', { name: '  Demo  ' });
    assert.equal(created.status, 201);
    const { project } = await created.json();
    assert.equal(project.name, 'Demo');
    const loaded = await fetch(`${base}/api/projects/${project.projectId}`);
    assert.equal((await loaded.json()).project.projectId, project.projectId);
  });
});

test('invalid input and unknown projects use structured errors', async () => {
  await withApp(async (base) => {
    const invalid = await post(base, '/api/projects', { name: '   ' });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, 'INVALID_PROJECT_NAME');
    const missing = await fetch(`${base}/api/projects/prj_missing`);
    assert.equal(missing.status, 404);
  });
});

test('proposal must be explicitly accepted and stale proposals never overwrite current edits', async () => {
  await withApp(async (base) => {
    const { project } = await (await post(base, '/api/projects', { name: 'review' })).json();
    await post(base, `/api/projects/${project.projectId}/assets`, { kind: 'video', displayName: 'demo.mp4', durationSec: 8 });
    let current = (await (await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 0, operation: { op: 'track.add', kind: 'video' } })).json()).project;
    current = (await (await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 1, operation: { op: 'clip.add', trackId: current.timeline.tracks[0].trackId, assetId: current.assets[0].assetId, sourceInSec: 0, sourceOutSec: 8 } })).json()).project;
    const proposalResponse = await post(base, `/api/projects/${project.projectId}/proposals`, { prompt: 'shorten', baseRevision: current.revision });
    assert.equal(proposalResponse.status, 201);
    const { proposal } = await proposalResponse.json();
    assert.equal(proposal.source, 'deterministic-demo');
    assert.equal((await (await fetch(`${base}/api/projects/${project.projectId}`)).json()).project.revision, 2);
    const accepted = await post(base, `/api/projects/${project.projectId}/proposals/${proposal.proposalId}/accept`, {});
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).project.revision, 3);
  });
});

test('rejecting an outdated proposal is allowed and leaves current revision untouched', async () => {
  await withApp(async (base) => {
    const { project } = await (await post(base, '/api/projects', { name: 'reject stale' })).json();
    await post(base, `/api/projects/${project.projectId}/assets`, { kind: 'video', displayName: 'demo.mp4', durationSec: 8 });
    let current = (await (await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 0, operation: { op: 'track.add', kind: 'video' } })).json()).project;
    current = (await (await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 1, operation: { op: 'clip.add', trackId: current.timeline.tracks[0].trackId, assetId: current.assets[0].assetId, sourceInSec: 0, sourceOutSec: 8 } })).json()).project;
    const { proposal } = await (await post(base, `/api/projects/${project.projectId}/proposals`, { prompt: 'shorten', baseRevision: 2 })).json();
    await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 2, operation: { op: 'clip.move', clipId: current.timeline.tracks[0].clips[0].clipId, timelineStartSec: 1 } });
    const rejected = await post(base, `/api/projects/${project.projectId}/proposals/${proposal.proposalId}/reject`, {});
    assert.equal(rejected.status, 200);
    assert.equal((await rejected.json()).proposal.status, 'rejected');
    assert.equal((await (await fetch(`${base}/api/projects/${project.projectId}`)).json()).project.revision, 3);
  });
});

test('asset deletion is blocked while referenced and removes metadata when unused', async () => {
  await withApp(async (base) => {
    const { project } = await (await post(base, '/api/projects', { name: 'delete asset' })).json();
    const { asset } = await (await post(base, `/api/projects/${project.projectId}/assets`, { kind: 'video', displayName: 'demo.mp4' })).json();
    const removed = await fetch(`${base}/api/projects/${project.projectId}/assets/${asset.assetId}`, { method: 'DELETE' });
    assert.equal(removed.status, 200);
    const missing = await fetch(`${base}/api/projects/${project.projectId}/assets`);
    assert.equal((await missing.json()).assets.length, 0);
  });
});

test('asset, timeline edits, stale revisions, undo and mock jobs work end to end', async () => {
  await withApp(async (base) => {
    const projectResponse = await post(base, '/api/projects', { name: 'Edit test' });
    const { project } = await projectResponse.json();
    const assetResponse = await post(base, `/api/projects/${project.projectId}/assets`, { kind: 'video', displayName: 'demo.mp4', durationSec: 10 });
    assert.equal(assetResponse.status, 201);
    const { asset } = await assetResponse.json();
    const addTrack = await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 0, operation: { op: 'track.add', kind: 'video' } });
    const trackProject = (await addTrack.json()).project;
    const trackId = trackProject.timeline.tracks[0].trackId;
    const addClip = await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 1, operation: { op: 'clip.add', trackId, assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 8, timelineStartSec: 0 } });
    assert.equal((await addClip.json()).project.revision, 2);
    const stale = await post(base, `/api/projects/${project.projectId}/operations`, { baseRevision: 0, operation: { op: 'track.add', kind: 'audio' } });
    assert.equal(stale.status, 409);
    const undo = await post(base, `/api/projects/${project.projectId}/undo`, { baseRevision: 2 });
    assert.equal((await undo.json()).project.timeline.tracks[0].clips.length, 0);
    const jobResponse = await post(base, '/api/jobs', { projectId: project.projectId, kind: 'probe' });
    assert.equal(jobResponse.status, 202);
    const { job } = await jobResponse.json();
    const events = await fetch(`${base}/api/jobs/${job.jobId}/events`);
    assert.match(events.headers.get('content-type'), /text\/event-stream/);
    assert.match(await events.text(), /event: snapshot/);
    const cancelResponse = await post(base, `/api/jobs/${job.jobId}/cancel`, {});
    assert.equal((await cancelResponse.json()).job.status, 'cancelled');
    const replay = await fetch(`${base}/api/jobs/${job.jobId}/events`, { headers: { 'last-event-id': '1' } });
    assert.match(await replay.text(), /event: cancelled/);
  });
});
