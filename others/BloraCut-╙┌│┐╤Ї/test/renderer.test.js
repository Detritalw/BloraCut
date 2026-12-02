import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { createRenderer } from '../src/core/renderer.js';
import { ffmpegSkip } from './helpers/ffmpeg.js';
import { createRenderProject, withRenderWorkspace } from './helpers/renderer.js';

test('renders a synthetic single-track A/V sequence and verifies output streams and duration', { skip: ffmpegSkip }, async () => {
  await withRenderWorkspace(async ({ root, mediaRoot, renderRoot }) => {
    const renderer = createRenderer({ mediaRoot, outputRoot: renderRoot, timeoutMs: 30_000 });
    const { project, trackId } = await createRenderProject({ root, mediaRoot });
    const output = await renderer.render({ jobId: 'job-test', project, trackId });
    assert.equal(output.status, 'completed');
    assert.ok(output.durationSec >= 1.8 && output.durationSec <= 2.2);
    assert.equal(output.streams.some((stream) => stream.kind === 'video'), true);
    assert.equal(output.streams.some((stream) => stream.kind === 'audio'), true);
    assert.equal(output.renderer, 'ffmpeg-poc');
    assert.equal((await readdir(renderRoot)).includes(output.filename), true);
  });
});

test('rejects a timeline gap and does not create renderer output', { skip: ffmpegSkip }, async () => {
  await withRenderWorkspace(async ({ root, mediaRoot, renderRoot }) => {
    const renderer = createRenderer({ mediaRoot, outputRoot: renderRoot, timeoutMs: 30_000 });
    const { project, trackId } = await createRenderProject({ root, mediaRoot });
    project.timeline.tracks[0].clips[0].timelineStartSec = 1;
    await assert.rejects(renderer.render({ jobId: 'job-gap', project, trackId }), { code: 'UNSUPPORTED_SEQUENCE' });
    await assert.rejects(readdir(renderRoot));
  });
});

test('rejects effects, speed changes and source ranges beyond asset duration', { skip: ffmpegSkip }, async () => {
  await withRenderWorkspace(async ({ root, mediaRoot, renderRoot }) => {
    const renderer = createRenderer({ mediaRoot, outputRoot: renderRoot });
    const { project, trackId } = await createRenderProject({ root, mediaRoot });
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
