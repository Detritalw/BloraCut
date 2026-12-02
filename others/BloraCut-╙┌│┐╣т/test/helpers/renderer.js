import { mkdtemp, rm, stat, copyFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createMediaService } from '../../src/core/media.js';
import { createProjectStore } from '../../src/core/projects.js';
import { runFfmpeg } from './ffmpeg.js';

export async function withRenderWorkspace(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-render-'));
  const mediaRoot = path.join(root, 'media');
  const renderRoot = path.join(root, 'renders');
  await mkdir(mediaRoot, { recursive: true });
  const sample = path.join(mediaRoot, 'synthetic.mp4');
  try {
    runFfmpeg(['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=12', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', sample]);
    await run({ root, mediaRoot, renderRoot, sample });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export async function createRenderProject({ root, mediaRoot, name = 'synthetic render' }) {
  const store = createProjectStore({ filePath: path.join(root, 'projects.json') });
  await store.ready();
  const project = await store.create({ name });
  const service = createMediaService({ root: mediaRoot });
  const sourcePath = path.join(mediaRoot, 'synthetic.mp4');
  const stats = await stat(sourcePath);
  const storageName = `ast_${randomUUID()}.mp4`;
  const storedPath = path.join(mediaRoot, storageName);
  await copyFile(sourcePath, storedPath);
  const { durationSec, streams, format } = await service.inspectFile(storedPath);
  const asset = await store.addImportedAsset(project.projectId, { assetId: path.basename(storageName, '.mp4'), kind: 'video', displayName: 'synthetic.mp4', status: 'ready', durationSec, streams, format, byteSize: stats.size, mimeType: 'video/mp4', storageName });
  const trackResult = await store.applyOperation(project.projectId, 0, { op: 'track.add', kind: 'video' });
  const clipResult = await store.applyOperation(project.projectId, 1, { op: 'clip.add', trackId: trackResult.project.timeline.tracks[0].trackId, assetId: asset.assetId, sourceInSec: 0, sourceOutSec: 2, timelineStartSec: 0 });
  return { store, project: clipResult.project, trackId: clipResult.project.timeline.tracks[0].trackId, media: service };
}
