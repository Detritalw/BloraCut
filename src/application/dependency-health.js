import { spawn } from 'node:child_process';

const executableChecks = new Map();

export function executableAvailable(command) {
  if (executableChecks.has(command)) return executableChecks.get(command);
  const promise = new Promise((resolve) => {
    const child = spawn(command, ['-version'], { shell: false, stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true });
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(false); }, 1000);
    child.once('error', () => { clearTimeout(timer); resolve(false); });
    child.once('close', (code) => { clearTimeout(timer); resolve(code === 0); });
  });
  executableChecks.set(command, promise);
  return promise;
}

export async function checkRuntimeDependencies({ ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg', ffprobe = process.env.FFPROBE_PATH ?? 'ffprobe' } = {}) {
  const checks = { store: true, ffmpeg: await executableAvailable(ffmpeg), ffprobe: await executableAvailable(ffprobe) };
  const healthy = Object.values(checks).every(Boolean);
  return { statusCode: healthy ? 200 : 503, body: { status: healthy ? 'ok' : 'degraded', checks } };
}
