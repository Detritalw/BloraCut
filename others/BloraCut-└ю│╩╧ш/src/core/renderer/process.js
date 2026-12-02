import { spawn } from 'node:child_process';
import { RenderError } from './errors.js';

export function createRenderProcessRunner({ ffmpeg, timeoutMs, spawnProcess = spawn }) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new TypeError('timeoutMs must be a positive safe integer');
  const active = new Map();

  function execute(jobId, args, outputPath) {
    return new Promise((resolve, reject) => {
      if (active.has(jobId)) {
        reject(new RenderError('RENDER_ALREADY_RUNNING', '该渲染任务已在执行。'));
        return;
      }
      let child;
      try {
        child = spawnProcess(ffmpeg, args, { shell: false, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      } catch {
        reject(new RenderError('RENDER_START_FAILED', '无法启动渲染器。'));
        return;
      }
      const entry = { child, timedOut: false, forceKillTimer: null };
      active.set(jobId, entry);
      const cleanup = () => {
        clearTimeout(entry.timeoutTimer);
        clearTimeout(entry.forceKillTimer);
        if (active.get(jobId) === entry) active.delete(jobId);
      };
      child.stderr.resume();
      entry.timeoutTimer = setTimeout(() => { entry.timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
      child.once('error', () => { cleanup(); reject(new RenderError('RENDER_START_FAILED', '无法启动渲染器。')); });
      child.once('close', (code, signal) => {
        cleanup();
        if (signal === 'SIGTERM' || signal === 'SIGKILL') return reject(new RenderError(entry.timedOut ? 'RENDER_TIMEOUT' : 'RENDER_CANCELLED', entry.timedOut ? '渲染超时。' : '渲染已取消。'));
        if (code !== 0) return reject(new RenderError('RENDER_FAILED', '渲染失败。'));
        resolve(outputPath);
      });
    });
  }

  function cancel(jobId) {
    const entry = active.get(jobId);
    if (!entry) return false;
    entry.child.kill('SIGTERM');
    if (!entry.forceKillTimer) {
      entry.forceKillTimer = setTimeout(() => entry.child.kill('SIGKILL'), 2500);
      entry.forceKillTimer.unref();
    }
    return true;
  }

  return { execute, cancel };
}
