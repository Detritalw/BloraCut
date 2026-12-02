import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { executableAvailable } from '../src/application/dependency-health.js';

function fakeChild() {
  const child = new EventEmitter();
  child.kill = (signal) => { child.signal = signal; };
  return child;
}

test('dependency probe handles synchronous spawn errors and caches the result', async () => {
  let calls = 0;
  const command = `missing-${Date.now()}`;
  const available = await executableAvailable(command, { spawnProcess() { calls += 1; throw new Error('missing'); } });
  assert.equal(available, false);
  assert.equal(await executableAvailable(command, { spawnProcess() { calls += 1; } }), false);
  assert.equal(calls, 1);
});

test('dependency probe timeout settles once and kills the child', async () => {
  const child = fakeChild();
  const command = `slow-${Date.now()}`;
  assert.equal(await executableAvailable(command, { timeoutMs: 5, spawnProcess: () => child }), false);
  assert.equal(child.signal, 'SIGKILL');
  child.emit('close', 0);
});

test('dependency probe cache expires so recovery is observable', async () => {
  let calls = 0;
  const command = `recovering-${Date.now()}`;
  const spawnProcess = () => { calls += 1; throw new Error('missing'); };
  assert.equal(await executableAvailable(command, { cacheMs: 0, spawnProcess }), false);
  assert.equal(await executableAvailable(command, { cacheMs: 0, spawnProcess }), false);
  assert.equal(calls, 2);
});

test('dependency probe reuses concurrent checks within the cache window', async () => {
  let calls = 0;
  const child = fakeChild();
  const command = `cached-${Date.now()}`;
  const spawnProcess = () => { calls += 1; return child; };
  const first = executableAvailable(command, { spawnProcess });
  const second = executableAvailable(command, { spawnProcess });
  child.emit('close', 0);
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.equal(calls, 1);
});
