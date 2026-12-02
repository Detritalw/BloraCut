import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createFrameExtractor } from '../src/core/analyzer/frame-extractor.js';

function createChild() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => true;
  return child;
}

test('frame extraction requires positive integer resource limits', () => {
  for (const timeoutMs of [0, -1, 1.5, Infinity]) {
    assert.throws(() => createFrameExtractor({ ffmpeg: 'ffmpeg', timeoutMs, maxConcurrent: 1 }), /timeoutMs/);
  }
  for (const maxConcurrent of [0, -1, 1.5, Infinity]) {
    assert.throws(() => createFrameExtractor({ ffmpeg: 'ffmpeg', timeoutMs: 100, maxConcurrent }), /maxConcurrent/);
  }
});

test('invalid frame indexes do not consume extractor capacity', async () => {
  let child;
  const extract = createFrameExtractor({
    ffmpeg: 'ffmpeg',
    timeoutMs: 100,
    maxConcurrent: 1,
    spawnProcess() {
      child = createChild();
      setImmediate(() => {
        child.stdout.end(Buffer.alloc(160 * 90 * 3));
        child.emit('close', 0, null);
      });
      return child;
    },
  });

  for (const indexes of [[], [1.5], [-1], [0, 1, 2, 3, 4, 5]]) {
    await assert.rejects(extract('/media/input.mp4', indexes), { code: 'INVALID_SAMPLING_INPUT' });
  }
  assert.equal((await extract('/media/input.mp4', [0])).length, 1);
});

test('frame extraction rejects pre-aborted requests without starting a process', async () => {
  let starts = 0;
  const controller = new AbortController();
  controller.abort();
  const extract = createFrameExtractor({ ffmpeg: 'ffmpeg', timeoutMs: 100, maxConcurrent: 1, spawnProcess() { starts += 1; return createChild(); } });

  await assert.rejects(extract('/media/input.mp4', [0], controller.signal), { code: 'ANALYSIS_CANCELLED' });
  assert.equal(starts, 0);
});

test('frame extraction releases concurrency capacity after spawn errors', async () => {
  let shouldFail = true;
  let child;
  const extract = createFrameExtractor({
    ffmpeg: 'ffmpeg',
    timeoutMs: 100,
    maxConcurrent: 1,
    spawnProcess() {
      if (shouldFail) {
        shouldFail = false;
        throw new Error('spawn failed');
      }
      child = createChild();
      setImmediate(() => {
        child.stdout.end(Buffer.alloc(160 * 90 * 3));
        child.emit('close', 0, null);
      });
      return child;
    },
  });

  await assert.rejects(extract('/media/input.mp4', [0]), { code: 'ANALYZER_START_FAILED' });
  const frames = await extract('/media/input.mp4', [0]);
  assert.equal(frames.length, 1);
});

test('frame extraction maps synchronous process-start failures to analyzer errors', async () => {
  const extract = createFrameExtractor({
    ffmpeg: 'ffmpeg', timeoutMs: 100, maxConcurrent: 1,
    spawnProcess() { throw new Error('spawn failed: /private/bin/ffmpeg'); },
  });
  await assert.rejects(extract('/media/input.mp4', [0]), (error) => {
    assert.equal(error.code, 'ANALYZER_START_FAILED');
    assert.equal(error.status, 503);
    assert.doesNotMatch(error.message, /private|ffmpeg|spawn failed/);
    return true;
  });
});

test('frame extraction does not expose asynchronous process-start errors', async () => {
  const child = createChild();
  const extract = createFrameExtractor({
    ffmpeg: 'ffmpeg', timeoutMs: 100, maxConcurrent: 1,
    spawnProcess() {
      setImmediate(() => child.emit('error', new Error('spawn /private/bin/ffmpeg failed')));
      return child;
    },
  });

  await assert.rejects(extract('/media/input.mp4', [0]), (error) => {
    assert.equal(error.code, 'ANALYZER_START_FAILED');
    assert.doesNotMatch(error.message, /private|ffmpeg/);
    return true;
  });
});

test('frame extraction does not expose process stderr in failures', async () => {
  const child = createChild();
  const extract = createFrameExtractor({
    ffmpeg: 'ffmpeg', timeoutMs: 100, maxConcurrent: 1,
    spawnProcess() {
      setImmediate(() => {
        child.stderr.write('failed reading /private/media/secret.mp4');
        child.emit('close', 1, null);
      });
      return child;
    },
  });
  await assert.rejects(extract('/private/media/secret.mp4', [0]), (error) => {
    assert.equal(error.code, 'ANALYSIS_FAILED');
    assert.doesNotMatch(error.message, /private|secret/);
    return true;
  });
});
