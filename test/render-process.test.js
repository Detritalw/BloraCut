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

test('render process runner bounds stderr and reports failed process output', async () => {
  const { runner, child } = createRunner();
  const pending = runner.execute('job_failed', [], '/renders/failed.mp4');
  child.stderr.emit('data', 'x'.repeat(5000));
  child.close(1);
  await assert.rejects(pending, (error) => error.code === 'RENDER_FAILED' && error.message.length === 1200);
});

test('render process runner distinguishes cancellation and timeout signals', async () => {
  const cancelled = createRunner();
  const cancellation = cancelled.runner.execute('job_cancelled', [], '/renders/cancelled.mp4');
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

test('render process runner maps spawn errors and clears active process ownership', async () => {
  const { runner, child } = createRunner();
  const pending = runner.execute('job_spawn_error', [], '/renders/error.mp4');
  const rejection = assert.rejects(pending, { code: 'RENDER_START_FAILED', message: 'spawn failed' });
  child.emit('error', new Error('spawn failed'));
  await rejection;
  assert.equal(runner.cancel('job_spawn_error'), false);
});
