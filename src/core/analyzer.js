import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createMediaService } from './media.js';
import { recommendLook, validateImageMetrics } from './group-prototypes.js';

export class AnalysisError extends Error {
  constructor(code, message, status = 422) { super(message); this.code = code; this.status = status; }
}

const SAMPLE_COUNT = 5;
const WIDTH = 160;
const HEIGHT = 90;
const BYTES_PER_SAMPLE = WIDTH * HEIGHT * 3;
const MAX_OUTPUT_BYTES = SAMPLE_COUNT * BYTES_PER_SAMPLE;

function median(values) {
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}

export function measureRgb24(buffer, width = WIDTH, height = HEIGHT) {
  const expected = width * height * 3;
  if (!Buffer.isBuffer(buffer) || buffer.length !== expected) throw new AnalysisError('INVALID_FRAME_BYTES', '抽样帧字节数不符合预期。');
  let luminanceTotal = 0;
  let saturationTotal = 0;
  const pixels = width * height;
  for (let offset = 0; offset < buffer.length; offset += 3) {
    const red = buffer[offset] / 255;
    const green = buffer[offset + 1] / 255;
    const blue = buffer[offset + 2] / 255;
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    luminanceTotal += 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    saturationTotal += maximum === 0 ? 0 : (maximum - minimum) / maximum;
  }
  return { brightness: luminanceTotal / pixels, saturation: saturationTotal / pixels };
}

function sampleFrameIndexes(durationSec, frameRate) {
  const nominalFrames = Math.max(1, Math.floor(durationSec * frameRate));
  const count = Math.min(SAMPLE_COUNT, nominalFrames);
  if (count === 1) return [Math.floor(nominalFrames / 2)];
  return Array.from({ length: count }, (_, index) => Math.floor((index + 1) * nominalFrames / (count + 1)));
}

export function createAnalyzer({ mediaRoot = process.env.BLORACUT_MEDIA_DIR ?? 'data/media', ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg', timeoutMs = 20_000, maxDurationSec = 3600, maxConcurrent = 1 } = {}) {
  const media = createMediaService({ root: mediaRoot });
  let activeCount = 0;

  async function extractFrames(filePath, timestamps, signal) {
    if (activeCount >= maxConcurrent) throw new AnalysisError('ANALYSIS_BUSY', '分析资源暂时繁忙，请稍后重试。', 429);
    activeCount += 1;
      const selectedFrames = timestamps.map((index) => `eq(n,${index})`).join('+');
      const filter = `select='${selectedFrames}',scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=decrease,pad=${WIDTH}:${HEIGHT}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=rgb24`;
    const args = ['-hide_banner', '-loglevel', 'error', '-i', filePath, '-an', '-vf', filter, '-map', '0:v:0', '-vsync', '0', '-frames:v', String(timestamps.length), '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'];
    try {
      return await new Promise((resolve, reject) => {
        const child = spawn(ffmpeg, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        const chunks = [];
        let outputBytes = 0;
        let stderr = '';
        let timedOut = false;
        let forceKillTimer = null;
        const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
        const abort = () => {
          child.kill('SIGTERM');
          forceKillTimer = setTimeout(() => child.kill('SIGKILL'), 500);
          forceKillTimer.unref?.();
        };
        signal?.addEventListener('abort', abort, { once: true });
        child.stdout.on('data', (chunk) => {
          outputBytes += chunk.length;
          if (outputBytes > MAX_OUTPUT_BYTES) { child.kill('SIGKILL'); return; }
          chunks.push(chunk);
        });
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-2000); });
        child.once('error', (error) => {
          clearTimeout(timer); clearTimeout(forceKillTimer); signal?.removeEventListener('abort', abort);
          reject(new AnalysisError('ANALYZER_START_FAILED', `无法启动媒体分析器：${error.message}`, 503));
        });
        child.once('close', (code, closeSignal) => {
          clearTimeout(timer); clearTimeout(forceKillTimer); signal?.removeEventListener('abort', abort);
          if (signal?.aborted) return reject(new AnalysisError('ANALYSIS_CANCELLED', '媒体分析已取消。', 409));
          if (timedOut) return reject(new AnalysisError('ANALYSIS_TIMEOUT', '媒体分析超过时间限制。', 408));
          if (outputBytes > MAX_OUTPUT_BYTES) return reject(new AnalysisError('ANALYSIS_OUTPUT_LIMIT', '分析输出超过固定采样上限。', 422));
          if (code !== 0 || closeSignal) return reject(new AnalysisError('ANALYSIS_FAILED', `无法完成媒体抽样分析。${stderr.slice(-300)}`));
          const output = Buffer.concat(chunks);
          if (output.length % BYTES_PER_SAMPLE !== 0 || output.length === 0) return reject(new AnalysisError('INCOMPLETE_SAMPLES', '可用抽样帧不足或输出不完整。'));
          const frames = [];
          for (let offset = 0; offset < output.length; offset += BYTES_PER_SAMPLE) frames.push(measureRgb24(output.subarray(offset, offset + BYTES_PER_SAMPLE)));
          resolve(frames);
        });
      });
    } finally { activeCount -= 1; }
  }

  return {
    limits: { maxSamples: SAMPLE_COUNT, width: WIDTH, height: HEIGHT, maxDurationSec, maxOutputBytes: MAX_OUTPUT_BYTES, timeoutMs, maxConcurrent },
    async analyze({ asset, signal }) {
      if (!asset || asset.kind !== 'video' || !asset.storageName || !Number.isFinite(asset.durationSec) || asset.durationSec <= 0 || asset.durationSec > maxDurationSec) throw new AnalysisError('UNSUPPORTED_ASSET', `分析只支持已导入且时长不超过 ${maxDurationSec} 秒的视频素材。`, 415);
      if (signal?.aborted) throw new AnalysisError('ANALYSIS_CANCELLED', '媒体分析已取消。', 409);
      let opened;
      try { opened = await media.openAsset(asset.storageName); }
      catch (error) { throw new AnalysisError('ASSET_UNAVAILABLE', '待分析素材不可用。', error.status ?? 404); }
      const filePath = opened.filePath;
      await opened.handle.close();
      const parsedRate = String(asset.frameRate ?? '').match(/^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
      const frameRate = parsedRate ? Number(parsedRate[1]) / Number(parsedRate[2]) : Number(asset.frameRate);
      const effectiveRate = Number.isFinite(frameRate) && frameRate > 0 && frameRate <= 120 ? frameRate : 1;
      const frameIndexes = sampleFrameIndexes(asset.durationSec, effectiveRate);
      const frames = await extractFrames(filePath, frameIndexes, signal);
      if (frames.length !== frameIndexes.length) throw new AnalysisError('INCOMPLETE_SAMPLES', '可用抽样帧少于预期，结果不可用于建议。');
      const sampleTimesSec = frameIndexes.map((index) => index / effectiveRate);
      const metrics = { brightness: median(frames.map((frame) => frame.brightness)), saturation: median(frames.map((frame) => frame.saturation)) };
      const validation = validateImageMetrics(metrics, { required: ['brightness', 'saturation'] });
      const recommendation = recommendLook(metrics);
      return {
        methodVersion: 'rgb24-sampled-v1',
        sampleCount: frames.length,
        sampleFrameIndexes: frameIndexes,
        sampleTimesSec,
        samplingFrameRate: effectiveRate,
        samplingTimeBasis: Number.isFinite(frameRate) && frameRate > 0 && frameRate <= 120 ? 'asset nominal frame rate; VFR may differ' : 'fallback 1fps approximate frame index',
        frameSize: { width: WIDTH, height: HEIGHT },
        metrics,
        validation,
        recommendation,
        limitations: [
          'Samples are selected at evenly spaced timestamps; short scenes may be missed.',
          'Brightness uses mean Rec. 709 luma over gamma-encoded RGB; saturation uses mean (max-min)/max.',
          'This is a deterministic technical proxy, not perceptual color grading or scene understanding.',
          'Only brightness and saturation are measured; contrast and temperature are not inferred.',
        ],
      };
    },
  };
}
