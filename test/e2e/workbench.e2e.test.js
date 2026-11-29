// Browser E2E for the split workbench (P1 acceptance gap).
// Uses playwright-core with the locally installed Chrome channel — no browser
// download, no sandbox bypass. Skips gracefully when Chrome is unavailable.
// Run: npm run test:e2e   (kept out of `npm test` so unit runs stay dependency-free)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createApp } from '../../src/api/app.js';
import { createProjectStore } from '../../src/core/projects.js';
import { createMediaService } from '../../src/core/media.js';
import { createRenderer } from '../../src/core/renderer.js';
import { ffmpegAvailable, runFfmpeg } from '../helpers/ffmpeg.js';

async function chromeAvailable() {
  try {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    await browser.close();
    return true;
  } catch { return false; }
}

const skip = !(await chromeAvailable()) ? 'Chrome unavailable for E2E' : !ffmpegAvailable() ? 'ffmpeg unavailable for E2E fixture' : false;

test('workbench boots, creates project, edits timeline and survives reload', { skip, timeout: 120_000 }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-e2e-'));
  const projects = createProjectStore({ filePath: path.join(directory, 'data.json') });
  await projects.ready();
  const media = createMediaService({ root: path.join(directory, 'media'), ffprobe: process.env.FFPROBE_PATH ?? 'ffprobe' });
  const app = createApp({ projects, media, renderer: createRenderer({ mediaRoot: path.join(directory, 'media'), outputRoot: path.join(directory, 'renders'), timeoutMs: 30_000 }) });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    await page.goto(base);
    await page.waitForSelector('#projectList');
    assert.equal(await page.textContent('.brand'), 'BloraCut');

    // Create a project via the UI prompt.
    page.once('dialog', (dialog) => dialog.accept('E2E 项目'));
    await page.click('#newProject');
    await page.waitForFunction(() => document.querySelector('#projectName').textContent === 'E2E 项目');
    assert.match(await page.textContent('#revision'), /Revision 0/);

    // Add a video track and verify revision + undo enablement.
    await page.click('#addVideoTrack');
    await page.waitForFunction(() => document.querySelector('#revision').textContent.includes('Revision 1'));
    assert.equal(await page.isDisabled('#undo'), false);
    await page.click('#undo');
    await page.waitForFunction(() => document.querySelector('#revision').textContent.includes('Revision 2'));
    await page.click('#redo');
    await page.waitForFunction(() => document.querySelector('#revision').textContent.includes('Revision 3'));

    // Upload a synthetic video through the real file input.
    const fixture = path.join(directory, 'fixture.mp4');
    runFfmpeg(['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=12', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', fixture]);
    await page.setInputFiles('#fileInput', fixture);
    await page.waitForSelector('[data-add-clip]', { timeout: 30_000 });
    await page.click('[data-add-clip]');
    await page.waitForSelector('.clip');
    assert.match(await page.textContent('#revision'), /Revision 4/);

    // Reload: last-project preference restores state from the server.
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#projectName').textContent === 'E2E 项目');
    await page.waitForSelector('.clip');
    assert.match(await page.textContent('#revision'), /Revision 4/);

    // Advisory/proposal panel present; deterministic demo proposal flow works.
    await page.fill('#prompt', '把片段缩短一些');
    await page.click('#createProposal');
    try { await page.waitForSelector('[data-decision="accept"]', { timeout: 10_000 }); }
    catch (error) {
      const debug = await page.evaluate(() => ({ error: document.querySelector('#errorMessage').textContent, review: document.querySelector('#proposalReview').innerHTML, hidden: document.querySelector('#proposalReview').hidden, revision: document.querySelector('#revision').textContent }));
      throw new Error(`proposal UI missing: ${JSON.stringify(debug)}`);
    }
    await page.click('[data-decision="accept"]');
    await page.waitForFunction(() => document.querySelector('#proposalReview').textContent.includes('accepted'));
    assert.match(await page.textContent('#revision'), /Revision 5/);

    // Milestone B: export the confirmed revision through the unified render Job
    // and play the artifact in the browser.
    await page.click('#openExport');
    await page.waitForSelector('#exportDialog[open]');
    assert.equal(await page.isDisabled('#startExport'), false);
    await page.click('#startExport');
    await page.waitForSelector('#exportResult:not([hidden])', { timeout: 40_000 });
    assert.equal(await page.textContent('#exportError'), '');
    await page.waitForFunction(() => { const video = document.querySelector('#exportVideo'); return video.readyState >= 1 && video.videoWidth > 0; }, null, { timeout: 20_000 });
    const artifact = await page.evaluate(() => { const video = document.querySelector('#exportVideo'); return { width: video.videoWidth, height: video.videoHeight, duration: video.duration }; });
    assert.equal(artifact.width, 160);
    assert.equal(artifact.height, 90);
    assert.ok(Math.abs(artifact.duration - 2) <= 0.25, `unexpected artifact duration ${artifact.duration}`);
    const downloadHref = await page.getAttribute('#exportDownload', 'href');
    const download = await page.request.get(base + downloadHref);
    assert.equal(download.status(), 200);
    assert.match(download.headers()['content-type'], /video\/mp4/);
    assert.ok((await download.body()).length > 1000);

    // Cancel path returns to an idle, retryable dialog state.
    await page.click('#closeExport');
    await page.click('#openExport');
    await page.click('#startExport');
    await page.click('#cancelExport');
    await page.waitForFunction(() => /已取消/.test(document.querySelector('#exportError').textContent), null, { timeout: 20_000 });
    assert.equal(await page.isDisabled('#startExport'), false);
    await page.click('#closeExport');

    assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join('; ')}`);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true });
  }
});
