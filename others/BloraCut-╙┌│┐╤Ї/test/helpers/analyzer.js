import { copyFile, mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createMediaService } from '../../src/core/media.js';
import { runFfmpeg } from './ffmpeg.js';

export async function withAnalyzerWorkspace(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-analyzer-'));
  const mediaRoot = path.join(root, 'media');
  await mkdir(mediaRoot);
  try { await run({ root, mediaRoot }); }
  finally { await rm(root, { recursive: true, force: true }); }
}

export function generateAnalyzerVideo(root, name, color) {
  const filePath = path.join(root, name);
  runFfmpeg(['-f', 'lavfi', '-i', `color=c=${color}:size=320x180:rate=2:d=3`, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', filePath], { timeout: 15_000 });
  return filePath;
}

export async function importAnalyzerVideo({ source, mediaRoot, displayName = path.basename(source) }) {
  const storageName = `ast_${randomUUID()}.mp4`;
  const storedPath = path.join(mediaRoot, storageName);
  await copyFile(source, storedPath);
  const [{ durationSec }, file] = await Promise.all([
    createMediaService({ root: mediaRoot }).inspectFile(storedPath),
    stat(storedPath),
  ]);
  return {
    asset: { assetId: path.basename(storageName, '.mp4'), kind: 'video', storageName, durationSec },
    byteSize: file.size,
  };
}
