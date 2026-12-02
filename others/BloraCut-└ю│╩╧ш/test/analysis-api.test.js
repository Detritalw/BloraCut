import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createAnalyzer } from '../src/core/analyzer.js';
import { createMediaService } from '../src/core/media.js';
import { ffmpegSkip, runFfmpeg } from './helpers/ffmpeg.js';
import { withApp, post } from './helpers/app.js';

test('analyze Job uses owned assets, records review-only advisories and preserves revisions', { skip: ffmpegSkip }, async () => {
  await withApp(async (base, { projects, directory, mediaRoot, fixture, metadata, asset }) => {
    const before = projects.get(asset.projectId);
    const response = await post(base, '/api/jobs', { projectId: asset.projectId, kind: 'analyze', assetId: asset.assetId });
    assert.equal(response.status, 202);
    const { job } = await response.json();
    let completed;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      completed = projects.getJob(job.jobId);
      if (['completed', 'failed'].includes(completed.status)) break;
    }
    assert.equal(completed.status, 'completed', completed.error);
    assert.equal(completed.result.schemaVersion, 1);
    assert.equal(completed.result.methodVersion, 'rgb24-sampled-v1');
    assert.equal(completed.result.metrics.brightness, 0);
    assert.equal(completed.result.validation.complete, true);
    assert.equal(completed.result.recommendation.schemaVersion, 1);
    assert.equal(completed.result.recommendation.structuredEffects.some((effect) => effect.type === 'brightnessContrast'), true);
    assert.ok(completed.result.advisoryId);
    assert.equal(JSON.stringify(completed).includes(mediaRoot), false);
    assert.equal(projects.get(asset.projectId).revision, before.revision);

    const { advisories } = await (await fetch(`${base}/api/projects/${asset.projectId}/advisories`)).json();
    assert.equal(advisories.length, 1);
    const acknowledged = await post(base, `/api/projects/${asset.projectId}/advisories/${advisories[0].advisoryId}/accept`, {});
    assert.equal(acknowledged.status, 200);
    assert.equal((await acknowledged.json()).applied, false);

    const missingInput = await post(base, '/api/jobs', { projectId: asset.projectId, kind: 'analyze' });
    assert.equal(missingInput.status, 400);
    const foreignAsset = await post(base, '/api/jobs', { projectId: asset.projectId, kind: 'analyze', assetId: 'ast_foreign' });
    assert.equal(foreignAsset.status, 404);

    const secondName = `ast_${randomUUID()}.mp4`;
    await copyFile(fixture, path.join(mediaRoot, secondName));
    const secondAsset = await projects.addImportedAsset(asset.projectId, { assetId: path.basename(secondName, '.mp4'), kind: 'video', displayName: 'second.mp4', status: 'ready', durationSec: metadata.durationSec, streams: metadata.streams, format: metadata.format, mimeType: 'video/mp4', byteSize: (await stat(path.join(mediaRoot, secondName))).size, storageName: secondName });
    const idempotent = await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'analysis-a' }, body: JSON.stringify({ projectId: asset.projectId, kind: 'analyze', assetId: asset.assetId }) });
    assert.equal(idempotent.status, 202);
    const idempotentJob = (await idempotent.json()).job;
    const conflict = await fetch(`${base}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'analysis-a' }, body: JSON.stringify({ projectId: asset.projectId, kind: 'analyze', assetId: secondAsset.assetId }) });
    assert.equal(conflict.status, 409);
    assert.equal(idempotentJob.input.assetId, asset.assetId);
  }, {
    setup: async ({ directory, projects }) => {
      const mediaRoot = path.join(directory, 'media');
      await mkdir(mediaRoot, { recursive: true });
      const fixture = path.join(directory, 'fixture.mp4');
      runFfmpeg(['-f', 'lavfi', '-i', 'color=c=black:size=64x64:rate=2:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', fixture], { timeout: 15_000 });
      const storageName = `ast_${randomUUID()}.mp4`;
      await copyFile(fixture, path.join(mediaRoot, storageName));
      const media = createMediaService({ root: mediaRoot });
      const metadata = await media.inspectFile(path.join(mediaRoot, storageName));
      const project = await projects.create({ name: 'analysis' });
      const asset = await projects.addImportedAsset(project.projectId, { assetId: path.basename(storageName, '.mp4'), kind: 'video', displayName: 'black.mp4', status: 'ready', durationSec: metadata.durationSec, streams: metadata.streams, format: metadata.format, mimeType: 'video/mp4', byteSize: (await stat(path.join(mediaRoot, storageName))).size, storageName });
      return { mediaRoot, fixture, metadata, asset, services: { media, analyzer: createAnalyzer({ mediaRoot }) } };
    },
  });
});
