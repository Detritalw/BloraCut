import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimelineClock } from '../src/web/preview/timeline-clock.js';
import { createManualFrames } from './helpers/manual-frames.js';

test('timeline clock clamps frame gaps, ignores negative time and stops scheduling', () => {
  const frames = createManualFrames();
  const elapsed = [];
  const clock = createTimelineClock({ onTick: (seconds) => elapsed.push(seconds), requestFrame: frames.request, cancelFrame: frames.cancel, now: () => 1000 });

  clock.start();
  frames.tick(1016);
  frames.tick(900);
  frames.tick(1500);
  assert.deepEqual(elapsed, [0.016, 0, 0.1]);
  assert.equal(frames.size(), 1);

  clock.stop();
  assert.equal(clock.isActive(), false);
  assert.equal(frames.size(), 0);
  frames.tick(2000);
  assert.equal(elapsed.length, 3);
});

test('timeline clock stops immediately when its consumer completes', () => {
  const frames = createManualFrames();
  let clock;
  clock = createTimelineClock({ onTick: () => clock.stop(), requestFrame: frames.request, cancelFrame: frames.cancel, now: () => 0 });
  clock.start();
  frames.tick(16);
  assert.equal(frames.size(), 0);
});
