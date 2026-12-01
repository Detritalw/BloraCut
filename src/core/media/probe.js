import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { MediaError } from './errors.js';

export function normalizeProbeResult(result) {
  const streams = Array.isArray(result.streams) ? result.streams : [];
  const video = streams.find((stream) => stream.codec_type === 'video');
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  if (!video && !audio) throw new MediaError('UNSUPPORTED_MEDIA', '文件中没有可用的视频或音频流。', 415);
  const durationSec = Number(result.format?.duration);
  if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > 3600) throw new MediaError('INVALID_MEDIA_DURATION', '媒体时长必须大于 0 且不超过 1 小时。', 422);
  const normalizedStreams = streams
    .filter((stream) => ['video', 'audio'].includes(stream.codec_type))
    .map((stream) => ({
      kind: stream.codec_type,
      codec: stream.codec_name ?? null,
      ...(stream.width ? { width: stream.width } : {}),
      ...(stream.height ? { height: stream.height } : {}),
      ...(stream.r_frame_rate ? { frameRate: stream.r_frame_rate } : {}),
      ...(stream.sample_rate ? { sampleRate: Number(stream.sample_rate) } : {}),
      ...(stream.channels ? { channels: Number(stream.channels) } : {}),
    }));
  return { durationSec, format: result.format?.format_name ?? null, streams: normalizedStreams };
}

export async function probeMedia(filePath, { ffprobe, timeoutMs, maxOutputBytes = 64_000 }) {
  const child = spawn(ffprobe, ['-v', 'error', '-show_entries', 'format=duration,format_name:stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels', '-of', 'json', filePath], { shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let stdout = '';
  let stderr = '';
  let outputExceeded = false;
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; if (stdout.length > maxOutputBytes) { outputExceeded = true; child.kill('SIGKILL'); } });
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4096); });
  const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
  try {
    const [code] = await once(child, 'close');
    if (outputExceeded) throw new MediaError('MEDIA_PROBE_OUTPUT_LIMIT', '媒体探测器输出超出安全限制。', 422);
    if (code !== 0) throw new MediaError('MEDIA_PROBE_FAILED', `无法识别媒体文件。${stderr.slice(0, 300)}`, 422);
    let result;
    try { result = JSON.parse(stdout); } catch { throw new MediaError('MEDIA_PROBE_FAILED', '媒体探测器返回了无效数据。', 422); }
    return normalizeProbeResult(result);
  } finally { clearTimeout(timer); }
}
