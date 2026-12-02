import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRenderer } from '../src/core/renderer.js';
import { createMediaService } from '../src/core/media.js';
import { ffmpegSkip, runFfmpeg } from './helpers/ffmpeg.js';
import { createRenderProject, withRenderWorkspace } from './helpers/renderer.js';

test('renders a short BGM mix and keeps output duration aligned with the video track', { skip: ffmpegSkip }, async () => {
  await withRenderWorkspace(async ({ root, mediaRoot, renderRoot }) => {
    const bgmPath = path.join(mediaRoot, 'synthetic-bgm.wav');
    runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000', '-t', '3', '-c:a', 'pcm_s16le', bgmPath]);
    const { store, project, trackId } = await createRenderProject({ root, mediaRoot });
    const stats = await stat(bgmPath);
    const storageName = `ast_${randomUUID()}.wav`;
    await copyFile(bgmPath, path.join(mediaRoot, storageName));
    const media = createMediaService({ root: mediaRoot });
    const { durationSec, streams, format } = await media.inspectFile(path.join(mediaRoot, storageName));
    const asset = await store.addImportedAsset(project.projectId, {
      assetId: path.basename(storageName, '.wav'), kind: 'audio', displayName: 'bgm.wav', status: 'ready',
      durationSec, streams, format, byteSize: stats.size, mimeType: 'audio/wav', storageName,
    });
    const music = await store.applyOperation(project.projectId, project.revision, {
      op: 'audio.music.set', assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 3,
      timelineStartSec: 0.5, volume: 0.3, fadeInSec: 0.5, fadeOutSec: 0.5, loop: false,
    });
    assert.equal(music.error, undefined);
    const renderer = createRenderer({ mediaRoot, outputRoot: renderRoot, timeoutMs: 30_000 });
    const output = await renderer.render({ jobId: 'job-bgm-mix', project: music.project, trackId });
    assert.equal(output.status, 'completed');
    assert.ok(output.durationSec >= 1.8 && output.durationSec <= 2.2, `duration ${output.durationSec}`);
    assert.equal(output.streams.some((stream) => stream.kind === 'audio'), true);
    assert.equal(output.limitations.includes('bgm-mix'), true);
  });
});