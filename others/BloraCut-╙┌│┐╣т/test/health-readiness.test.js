import test from 'node:test';
import assert from 'node:assert/strict';
import { ffmpegAvailable } from './helpers/ffmpeg.js';
import { withApp } from './helpers/app.js';

test('health endpoint reports readiness consistent with installed dependencies', async () => {
  await withApp(async (base) => {
    const response = await fetch(`${base}/api/health`);
    const available = ffmpegAvailable();
    assert.equal(response.status, available ? 200 : 503);
    const health = await response.json();
    assert.equal(health.status, available ? 'ok' : 'degraded');
    assert.equal(health.checks.store, true);
    assert.equal(typeof health.checks.ffmpeg, 'boolean');
    assert.equal(typeof health.checks.ffprobe, 'boolean');
    if (available) assert.deepEqual(health.checks, { store: true, ffmpeg: true, ffprobe: true });
  });
});
