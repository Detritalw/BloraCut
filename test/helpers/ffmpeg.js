// Shared FFmpeg fixture helper for tests.
// Honors FFMPEG_PATH like src/core does, and reports actionable errors when
// the binary is missing (instead of "Unable to create fixture: undefined").
import { spawnSync } from 'node:child_process';

export const ffmpegBinary = process.env.FFMPEG_PATH ?? 'ffmpeg';

export function ffmpegAvailable() {
  const probe = spawnSync(ffmpegBinary, ['-version'], { timeout: 5_000 });
  return probe.status === 0;
}

export function runFfmpeg(args, { timeout = 20_000 } = {}) {
  const result = spawnSync(ffmpegBinary, ['-hide_banner', '-loglevel', 'error', ...args], { timeout, encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    const reason = result.error?.code === 'ENOENT'
      ? `ffmpeg 不可用（${ffmpegBinary}）。安装 ffmpeg 或设置 FFMPEG_PATH。`
      : String(result.stderr || result.error?.message || `exit ${result.status}`);
    throw new Error(`FFmpeg fixture failed: ${reason}`);
  }
  return result;
}

// node:test skip option helper: media-dependent suites use { skip: ffmpegSkip }
export const ffmpegSkip = ffmpegAvailable() ? false : 'ffmpeg unavailable; install it or set FFMPEG_PATH';
