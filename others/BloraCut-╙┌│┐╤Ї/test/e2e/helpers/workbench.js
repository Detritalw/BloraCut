import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const playwright = await import('playwright-core').catch(() => null);
const chromium = playwright?.chromium;
import { createApp } from '../../../src/api/app.js';
import { createProjectStore } from '../../../src/core/projects.js';
import { createMediaService } from '../../../src/core/media.js';
import { createRenderer } from '../../../src/core/renderer.js';
import { availableEncoders, ffmpegAvailable, h264EncoderAvailable } from '../../helpers/ffmpeg.js';

export async function chromeAvailable() {
  if (!chromium) return false;
  try {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    await browser.close();
    return true;
  } catch { return false; }
}

const encoders = availableEncoders();
export const e2eSkip = !chromium ? 'playwright-core unavailable for E2E' : !(await chromeAvailable()) ? 'Chrome unavailable for E2E' : !ffmpegAvailable() || !encoders.some((encoder) => ['libx264', 'libopenh264', 'h264'].includes(encoder)) ? 'FFmpeg unavailable or has no usable H.264 encoder' : false;
export const renderE2eSkip = e2eSkip || !h264EncoderAvailable() ? e2eSkip || 'libx264 unavailable for renderer PoC' : false;

export async function withWorkbench(run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-e2e-'));
  const mediaRoot = path.join(directory, 'media');
  const projects = createProjectStore({ filePath: path.join(directory, 'data.json') });
  let app;
  let browser;
  try {
    await projects.ready();
    const media = createMediaService({ root: mediaRoot, ffprobe: process.env.FFPROBE_PATH ?? 'ffprobe' });
    app = createApp({ projects, media, renderer: createRenderer({ mediaRoot, outputRoot: path.join(directory, 'renders'), timeoutMs: 30_000 }) });
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    const base = `http://127.0.0.1:${app.address().port}`;
    await run({ base, browser, page, pageErrors, directory, projects });
    assertNoPageErrors(pageErrors);
  } finally {
    await browser?.close();
    if (app?.listening) await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true });
  }
}

export function assertNoPageErrors(errors) {
  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);
}
