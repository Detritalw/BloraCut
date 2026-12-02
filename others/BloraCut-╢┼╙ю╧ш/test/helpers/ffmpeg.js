// Shared FFmpeg fixture helper for tests.
// Honors FFMPEG_PATH like src/core does, and reports actionable errors when
// the binary is missing (instead of "Unable to create fixture: undefined").
import { spawnSync } from 'node:child_process';

export const ffmpegBinary = process.env.FFMPEG_PATH ?? 'ffmpeg';

export function ffmpegAvailable() {
  const version = spawnSync(ffmpegBinary, ['-version'], { timeout: 5_000 });
  return version.status === 0;
}

export function h264EncoderAvailable() {
  return availableEncoders().includes('libx264');
}

export function availableEncoders() {
  if (!ffmpegAvailable()) return [];
  const encoders = spawnSync(ffmpegBinary, ['-hide_banner', '-encoders'], { timeout: 5_000, encoding: 'utf8' });
  if (encoders.status !== 0) return [];
  return [...encoders.stdout.matchAll(/^\s+V\S*\s+(\S+)/gm)].map((match) => match[1]);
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
export const ffmpegSkip = h264EncoderAvailable() ? false : 'FFmpeg unavailable or missing libx264; install an H.264-enabled build or set FFMPEG_PATH';
