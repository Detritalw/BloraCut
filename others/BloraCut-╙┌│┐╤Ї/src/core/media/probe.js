import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { MediaError } from './errors.js';

export function normalizeProbeResult(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result)
    || !result.format || typeof result.format !== 'object' || Array.isArray(result.format)
    || !Array.isArray(result.streams)
    || result.streams.some((stream) => !stream || typeof stream !== 'object' || Array.isArray(stream))) {
    throw new MediaError('MEDIA_PROBE_FAILED', '媒体探测器返回了无效数据。', 422);
  }
  const streams = result.streams;
  const video = streams.find((stream) => stream.codec_type === 'video');
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  if (!video && !audio) throw new MediaError('UNSUPPORTED_MEDIA', '文件中没有可用的视频或音频流。', 415);
  if (result.format.format_name !== undefined && result.format.format_name !== null && typeof result.format.format_name !== 'string') {
    throw new MediaError('MEDIA_PROBE_FAILED', '媒体探测器返回了无效数据。', 422);
  }
  const durationValue = result.format.duration;
  if (typeof durationValue !== 'number' && (typeof durationValue !== 'string' || !durationValue.trim())) {
    throw new MediaError('MEDIA_PROBE_FAILED', '媒体探测器返回了无效数据。', 422);
  }
  const durationSec = Number(durationValue);
  if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > 3600) throw new MediaError('INVALID_MEDIA_DURATION', '媒体时长必须大于 0 且不超过 1 小时。', 422);
  const normalizedStreams = streams
    .filter((stream) => ['video', 'audio'].includes(stream.codec_type))
    .map(normalizeStream);
  return { durationSec, format: result.format?.format_name ?? null, streams: normalizedStreams };
}

function normalizeStream(stream) {
  if (stream.codec_name !== undefined && stream.codec_name !== null && typeof stream.codec_name !== 'string') {
    throw new MediaError('MEDIA_PROBE_FAILED', '媒体探测器返回了无效数据。', 422);
  }
  if (stream.r_frame_rate !== undefined && stream.r_frame_rate !== null && typeof stream.r_frame_rate !== 'string') {
    throw new MediaError('MEDIA_PROBE_FAILED', '媒体探测器返回了无效数据。', 422);
  }
  const width = optionalPositiveInteger(stream.width);
  const height = optionalPositiveInteger(stream.height);
  const sampleRate = optionalPositiveNumber(stream.sample_rate);
  const channels = optionalPositiveInteger(stream.channels);
  if (width === null || height === null || sampleRate === null || channels === null) {
    throw new MediaError('MEDIA_PROBE_FAILED', '媒体探测器返回了无效数据。', 422);
  }
  return {
    kind: stream.codec_type,
    codec: stream.codec_name ?? null,
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(stream.r_frame_rate ? { frameRate: stream.r_frame_rate } : {}),
    ...(sampleRate === undefined ? {} : { sampleRate }),
    ...(channels === undefined ? {} : { channels }),
  };
}

function optionalPositiveInteger(value) {
  if (value === undefined || value === null || value === 0) return undefined;
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function optionalPositiveNumber(value) {
  if (value === undefined || value === null || value === 0) return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export async function probeMedia(filePath, { ffprobe, timeoutMs, maxOutputBytes = 64_000, spawnProcess = spawn }) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new TypeError('timeoutMs must be a positive safe integer');
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0) throw new TypeError('maxOutputBytes must be a positive safe integer');
  let child;
  try {
    child = spawnProcess(ffprobe, ['-v', 'error', '-show_entries', 'format=duration,format_name:stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels', '-of', 'json', filePath], { shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  } catch {
    throw new MediaError('MEDIA_PROBE_START_FAILED', '无法启动媒体探测器。', 503);
  }
  const stdout = [];
  let outputBytes = 0;
  let outputExceeded = false;
  let timedOut = false;
  child.stdout.on('data', (chunk) => {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    outputBytes += buffer.byteLength;
    if (outputBytes > maxOutputBytes) {
      outputExceeded = true;
      child.kill('SIGKILL');
      return;
    }
    stdout.push(buffer);
  });
  child.stderr.resume();
  const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
  try {
    let code;
    try {
      [code] = await once(child, 'close');
    } catch {
      throw new MediaError('MEDIA_PROBE_START_FAILED', '无法启动媒体探测器。', 503);
    }
    if (outputExceeded) throw new MediaError('MEDIA_PROBE_OUTPUT_LIMIT', '媒体探测器输出超出安全限制。', 422);
    if (timedOut) throw new MediaError('MEDIA_PROBE_TIMEOUT', '媒体探测超过时间限制。', 408);
    if (code !== 0) throw new MediaError('MEDIA_PROBE_FAILED', '无法识别媒体文件。', 422);
    let result;
    try { result = JSON.parse(Buffer.concat(stdout).toString('utf8')); } catch { throw new MediaError('MEDIA_PROBE_FAILED', '媒体探测器返回了无效数据。', 422); }
    return normalizeProbeResult(result);
  } finally { clearTimeout(timer); }
}
