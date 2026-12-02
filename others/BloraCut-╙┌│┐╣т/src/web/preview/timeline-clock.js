export function createTimelineClock({ onTick, requestFrame = requestAnimationFrame, cancelFrame = cancelAnimationFrame, now = () => performance.now() }) {
  let frameId = null;
  let previousNow = null;
  let active = false;

  function tick(timestamp) {
    if (!active) return;
    const elapsedSec = previousNow === null ? 0 : Math.max(0, Math.min(0.1, (timestamp - previousNow) / 1000));
    previousNow = timestamp;
    onTick(elapsedSec);
    if (active) frameId = requestFrame(tick);
  }

  function start() {
    stop();
    active = true;
    previousNow = now();
    frameId = requestFrame(tick);
  }

  function stop() {
    active = false;
    previousNow = null;
    if (frameId !== null) cancelFrame(frameId);
    frameId = null;
  }

  return { start, stop, isActive: () => active };
}
