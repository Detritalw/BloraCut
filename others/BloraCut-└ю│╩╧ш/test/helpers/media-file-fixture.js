import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runFfmpeg } from './ffmpeg.js';

export async function withMediaFixture(run, { withSample = true } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-media-'));
  const sample = path.join(directory, 'sample.mp4');
  try {
    if (withSample) runFfmpeg(['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=12', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', sample]);
    await run({ directory, sample, bytes: withSample ? await readFile(sample) : null });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
