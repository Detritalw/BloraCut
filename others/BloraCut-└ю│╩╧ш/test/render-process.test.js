import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createRenderProcessRunner } from '../src/core/renderer/process.js';

class FakeChild extends EventEmitter {
  constructor() {
    super();
    this.stderr = new PassThrough();
    this.kills = [];
  }

  kill(signal) {
    this.kills.push(signal);
    return true;
  }

  close(code = 0, signal = null) { this.emit('close', code, signal); }
}

function createRunner({ timeoutMs = 1000 } = {}) {
  const child = new FakeChild();
  const calls = [];
  const runner = createRenderProcessRunner({
    ffmpeg: 'ffmpeg-test',
    timeoutMs,
    spawnProcess: (...args) => { calls.push(args); return child; },
  });
  return { runner, child, calls };
}

test('render process runner uses constrained spawn options and resolves successful output', async () => {
  const { runner, child, calls } = createRunner();
  const pending = runner.execute('job_one', ['-hide_banner'], '/renders/one.mp4');
  assert.deepEqual(calls[0], ['ffmpeg-test', ['-hide_banner'], { shell: false, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }]);
  child.close(0);
  assert.equal(await pending, '/renders/one.mp4');
  assert.equal(runner.cancel('job_one'), false);
});

test('render process runner does not expose stderr from failed processes', async () => {
  const { runner, child } = createRunner();
  const pending = runner.execute('job_failed', [], '/renders/failed.mp4');
  child.stderr.emit('data', `secret path ${'/private/media/input.mp4'.repeat(250)}`);
  child.close(1);
  await assert.rejects(pending, { code: 'RENDER_FAILED', message: '渲染失败。' });
});

test('render process runner distinguishes cancellation and timeout signals', async () => {
  const cancelled = createRunner();
  const cancellation = cancelled.runner.execute('job_cancelled', [], '/renders/cancelled.mp4');
  assert.equal(cancelled.runner.cancel('job_cancelled'), true);
  assert.equal(cancelled.runner.cancel('job_cancelled'), true);
  cancelled.child.close(null, 'SIGTERM');
  await assert.rejects(cancellation, { code: 'RENDER_CANCELLED' });

  const timedOut = createRunner({ timeoutMs: 5 });
  const timeout = timedOut.runner.execute('job_timeout', [], '/renders/timeout.mp4');
  await new Promise((resolve) => setTimeout(resolve, 10));
  timedOut.child.close(null, 'SIGKILL');
  await assert.rejects(timeout, { code: 'RENDER_TIMEOUT' });
  assert.deepEqual(timedOut.child.kills, ['SIGKILL']);
});

test('render process runner hides process error details and clears active process ownership', async () => {
  const { runner, child } = createRunner();
  const pending = runner.execute('job_spawn_error', [], '/renders/error.mp4');
  const rejection = assert.rejects(pending, (error) => {
    assert.equal(error.code, 'RENDER_START_FAILED');
    assert.equal(error.message, '无法启动渲染器。');
    assert.doesNotMatch(error.message, /private|ffmpeg|spawn failed/);
    return true;
  });
  child.emit('error', new Error('spawn /private/bin/ffmpeg failed'));
  await rejection;
  assert.equal(runner.cancel('job_spawn_error'), false);
});

test('render process runner rejects duplicate active job IDs without replacing process ownership', async () => {
  const { runner, child, calls } = createRunner();
  const first = runner.execute('job_duplicate', [], '/renders/first.mp4');
  await assert.rejects(runner.execute('job_duplicate', [], '/renders/second.mp4'), { code: 'RENDER_ALREADY_RUNNING' });
  assert.equal(calls.length, 1);
  assert.equal(runner.cancel('job_duplicate'), true);
  child.close(null, 'SIGTERM');
  await assert.rejects(first, { code: 'RENDER_CANCELLED' });
  assert.equal(runner.cancel('job_duplicate'), false);
  const secondRun = runner.execute('job_duplicate', [], '/renders/retried.mp4');
  child.close(0);
  assert.equal(await secondRun, '/renders/retried.mp4');
  assert.equal(calls.length, 2);
});

test('render process runner validates timeout configuration', () => {
  for (const timeoutMs of [0, -1, 1.5, Infinity]) {
    assert.throws(() => createRenderProcessRunner({ ffmpeg: 'ffmpeg', timeoutMs }), /timeoutMs/);
  }
});

test('render process runner maps synchronous spawn errors and leaves job ID reusable', async () => {
  let attempts = 0;
  const child = new FakeChild();
  const runner = createRenderProcessRunner({
    ffmpeg: 'ffmpeg-test', timeoutMs: 1000,
    spawnProcess() {
      attempts += 1;
      if (attempts === 1) throw new Error('spawn /private/bin/ffmpeg failed');
      return child;
    },
  });
  await assert.rejects(runner.execute('job_retry', [], '/renders/retry.mp4'), (error) => {
    assert.equal(error.code, 'RENDER_START_FAILED');
    assert.doesNotMatch(error.message, /private|ffmpeg/);
    return true;
  });
  const retry = runner.execute('job_retry', [], '/renders/retry.mp4');
  child.close(0);
  assert.equal(await retry, '/renders/retry.mp4');
});
