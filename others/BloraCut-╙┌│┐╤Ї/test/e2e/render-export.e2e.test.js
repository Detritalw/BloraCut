import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { renderE2eSkip, withWorkbench } from './helpers/workbench.js';
import { createEditedProject } from './helpers/project-scenario.js';

function inspectStreams(filePath) {
  const result = spawnSync(process.env.FFPROBE_PATH ?? 'ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,duration',
    '-of', 'json', filePath,
  ], { encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.status, 0, result.stderr || 'ffprobe failed');
  return JSON.parse(result.stdout);
}

test('export downloads a playable artifact and cancellation remains retryable', { skip: renderE2eSkip, timeout: 120_000 }, async () => {
  await withWorkbench(async ({ page, directory, base }) => {
    await page.goto(base);
    await createEditedProject(page, directory);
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
    const artifactBytes = await download.body();
    assert.ok(artifactBytes.length > 1000);
    const artifactPath = `${directory}/export.mp4`;
    await writeFile(artifactPath, artifactBytes);
    const streams = inspectStreams(artifactPath);
    const audio = streams.streams.find((stream) => stream.codec_type === 'audio');
    const video = streams.streams.find((stream) => stream.codec_type === 'video');
    assert.ok(video, 'export must contain a video stream');
    assert.ok(audio, 'export must contain an audio stream');
    assert.equal(audio.codec_name, 'aac');
    assert.ok(Math.abs(Number(streams.format.duration) - 2) <= 0.25, `unexpected container duration ${streams.format.duration}`);
    assert.ok(Math.abs(Number(audio.duration) - Number(video.duration)) <= 0.25, `audio/video duration mismatch: ${audio.duration} vs ${video.duration}`);

    await page.click('#closeExport');
    await page.click('#openExport');
    await page.click('#startExport');
    await page.click('#cancelExport');
    await page.waitForFunction(() => /已取消/.test(document.querySelector('#exportError').textContent), null, { timeout: 20_000 });
    assert.equal(await page.isDisabled('#startExport'), false);
    await page.click('#closeExport');
  });
});
