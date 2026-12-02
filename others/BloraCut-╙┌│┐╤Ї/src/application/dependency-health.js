import { spawn } from 'node:child_process';

const executableChecks = new Map();
const CHECK_CACHE_MS = 30_000;

export function executableAvailable(command, { spawnProcess = spawn, timeoutMs = 1000, cacheMs = CHECK_CACHE_MS } = {}) {
  const cached = executableChecks.get(command);
  if (cached && Date.now() - cached.createdAt < cacheMs) return cached.promise;
  const promise = new Promise((resolve) => {
    let child;
    try {
      child = spawnProcess(command, ['-version'], { shell: false, stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true });
    } catch {
      resolve(false);
      return;
    }
    let settled = false;
    const finish = (available) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(available);
    };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(false); }, timeoutMs);
    child.once('error', () => finish(false));
    child.once('close', (code) => finish(code === 0));
  });
  const entry = { promise, createdAt: Date.now() };
  executableChecks.set(command, entry);
  if (cacheMs <= 0) promise.finally(() => {
    if (executableChecks.get(command) === entry) executableChecks.delete(command);
  });
  return promise;
}

export async function checkRuntimeDependencies({ ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg', ffprobe = process.env.FFPROBE_PATH ?? 'ffprobe' } = {}) {
  const checks = { store: true, ffmpeg: await executableAvailable(ffmpeg), ffprobe: await executableAvailable(ffprobe) };
  const healthy = Object.values(checks).every(Boolean);
  return { statusCode: healthy ? 200 : 503, body: { status: healthy ? 'ok' : 'degraded', checks } };
}
