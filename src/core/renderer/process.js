import { spawn } from 'node:child_process';
import { RenderError } from './errors.js';

export function createRenderProcessRunner({ ffmpeg, timeoutMs, spawnProcess = spawn }) {
  const active = new Map();

  function execute(jobId, args, outputPath) {
    return new Promise((resolve, reject) => {
      const child = spawnProcess(ffmpeg, args, { shell: false, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      active.set(jobId, child);
      let stderr = '';
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
      child.once('error', (error) => { clearTimeout(timer); active.delete(jobId); reject(new RenderError('RENDER_START_FAILED', error.message)); });
      child.once('close', (code, signal) => {
        clearTimeout(timer);
        active.delete(jobId);
        if (signal === 'SIGTERM' || signal === 'SIGKILL') return reject(new RenderError(timedOut ? 'RENDER_TIMEOUT' : 'RENDER_CANCELLED', timedOut ? '渲染超时。' : '渲染已取消。'));
        if (code !== 0) return reject(new RenderError('RENDER_FAILED', stderr.slice(-1200)));
        resolve(outputPath);
      });
    });
  }

  function cancel(jobId) {
    const child = active.get(jobId);
    if (!child) return false;
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 2500);
    timer.unref();
    return true;
  }

  return { execute, cancel };
}
