import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRenderer } from '../src/core/renderer.js';

test('renderer output store rejects traversal filenames and opens only managed results', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-render-open-'));
  const mediaRoot = path.join(root, 'media');
  const renderRoot = path.join(root, 'renders');
  await mkdir(mediaRoot, { recursive: true });
  await mkdir(renderRoot, { recursive: true });
  try {
    const renderer = createRenderer({ mediaRoot, outputRoot: renderRoot });
    assert.equal('outputRoot' in renderer, false);
    assert.equal(await renderer.openResult('../outside.mp4'), null);
    assert.equal(await renderer.openResult('missing.mp4'), null);
    await writeFile(path.join(renderRoot, 'result.mp4'), 'result');
    const opened = await renderer.openResult('result.mp4');
    assert.equal(opened.stats.size, 6);
    await opened.handle.close();
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('renderer closes already-opened source handles when a later asset cannot be opened', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-render-handles-'));
  let firstHandleClosed = false;
  let openCount = 0;
  const mediaService = {
    async openAsset() {
      openCount += 1;
      if (openCount === 2) throw new Error('second asset unavailable');
      return { handle: { async close() { firstHandleClosed = true; } } };
    },
  };
  try {
    const renderer = createRenderer({ mediaRoot: path.join(root, 'media'), outputRoot: path.join(root, 'renders'), mediaService });
    const project = {
      projectId: 'prj_test', revision: 0,
      assets: [
        { assetId: 'ast_one', kind: 'video', storageName: 'ast_one.mp4', durationSec: 2 },
        { assetId: 'ast_two', kind: 'video', storageName: 'ast_two.mp4', durationSec: 2 },
      ],
      timeline: { tracks: [{ trackId: 'track_one', kind: 'video', clips: [
        { clipId: 'clip_one', assetId: 'ast_one', sourceInSec: 0, sourceOutSec: 1, timelineStartSec: 0 },
        { clipId: 'clip_two', assetId: 'ast_two', sourceInSec: 0, sourceOutSec: 1, timelineStartSec: 1 },
      ] }] },
    };
    await assert.rejects(renderer.render({ jobId: 'job_handles', project, trackId: 'track_one' }), /second asset unavailable/);
    assert.equal(firstHandleClosed, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('renderer removes completed output that exceeds its configured size limit', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-render-size-'));
  const outputRoot = path.join(root, 'renders');
  const mediaService = {
    async openAsset() { return { handle: { async close() {} } }; },
    async inspectFile() { return { durationSec: 1, streams: [] }; },
  };
  const processRunner = {
    cancel() { return false; },
    async execute(_jobId, args, outputPath) { await writeFile(outputPath, 'too large'); },
  };
  const project = {
    projectId: 'prj_test', revision: 0,
    assets: [{ assetId: 'ast_one', kind: 'video', storageName: 'ast_one.mp4', durationSec: 1 }],
    timeline: { tracks: [{ trackId: 'track_one', kind: 'video', clips: [
      { clipId: 'clip_one', assetId: 'ast_one', sourceInSec: 0, sourceOutSec: 1, timelineStartSec: 0 },
    ] }] },
  };
  try {
    const renderer = createRenderer({ mediaRoot: path.join(root, 'media'), outputRoot, maxOutputBytes: 4, mediaService, processRunner });
    await assert.rejects(renderer.render({ jobId: 'job_size', project, trackId: 'track_one' }), { code: 'RENDER_OUTPUT_TOO_LARGE' });
    assert.deepEqual(await readdir(outputRoot), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('renderer failure cleanup preserves a replacement output path', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-render-replaced-'));
  const outputRoot = path.join(root, 'renders');
  const mediaService = {
    async openAsset() { return { handle: { async close() {} } }; },
    async inspectFile(outputPath) {
      await unlink(outputPath);
      await writeFile(outputPath, 'replacement');
      throw new Error('probe failed');
    },
  };
  const processRunner = {
    cancel() { return false; },
    async execute(_jobId, _args, outputPath) { await writeFile(outputPath, 'rendered'); },
  };
  const project = {
    projectId: 'prj_test', revision: 0,
    assets: [{ assetId: 'ast_one', kind: 'video', storageName: 'ast_one.mp4', durationSec: 1 }],
    timeline: { tracks: [{ trackId: 'track_one', kind: 'video', clips: [
      { clipId: 'clip_one', assetId: 'ast_one', sourceInSec: 0, sourceOutSec: 1, timelineStartSec: 0 },
    ] }] },
  };
  try {
    const renderer = createRenderer({ mediaRoot: path.join(root, 'media'), outputRoot, mediaService, processRunner });
    await assert.rejects(renderer.render({ jobId: 'job_replaced', project, trackId: 'track_one' }), /probe failed/);
    const files = await readdir(outputRoot);
    assert.equal(files.length, 1);
    assert.equal(await readFile(path.join(outputRoot, files[0]), 'utf8'), 'replacement');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('renderer removes a partial output when the render process fails', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-render-partial-'));
  const outputRoot = path.join(root, 'renders');
  const mediaService = {
    async openAsset() { return { handle: { async close() {} } }; },
  };
  const processRunner = {
    cancel() { return false; },
    async execute(_jobId, _args, outputPath) {
      await writeFile(outputPath, 'partial output');
      throw new Error('render failed');
    },
  };
  const project = {
    projectId: 'prj_test', revision: 0,
    assets: [{ assetId: 'ast_one', kind: 'video', storageName: 'ast_one.mp4', durationSec: 1 }],
    timeline: { tracks: [{ trackId: 'track_one', kind: 'video', clips: [
      { clipId: 'clip_one', assetId: 'ast_one', sourceInSec: 0, sourceOutSec: 1, timelineStartSec: 0 },
    ] }] },
  };
  try {
    const renderer = createRenderer({ mediaRoot: path.join(root, 'media'), outputRoot, mediaService, processRunner });
    await assert.rejects(renderer.render({ jobId: 'job_partial', project, trackId: 'track_one' }), /render failed/);
    assert.deepEqual(await readdir(outputRoot), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
