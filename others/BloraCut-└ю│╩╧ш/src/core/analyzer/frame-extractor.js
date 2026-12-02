import { spawn } from 'node:child_process';
import { AnalysisError } from './errors.js';
import { BYTES_PER_SAMPLE, HEIGHT, MAX_OUTPUT_BYTES, SAMPLE_COUNT, WIDTH } from './sampling.js';
import { measureFrame } from './metrics.js';

export function createFrameExtractor({ ffmpeg, timeoutMs, maxConcurrent, spawnProcess = spawn }) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new TypeError('timeoutMs must be a positive safe integer');
  if (!Number.isSafeInteger(maxConcurrent) || maxConcurrent <= 0) throw new TypeError('maxConcurrent must be a positive safe integer');
  let activeCount = 0;

  return async function extractFrames(filePath, frameIndexes, signal) {
    if (signal?.aborted) throw new AnalysisError('ANALYSIS_CANCELLED', '媒体分析已取消。', 409);
    if (!Array.isArray(frameIndexes) || frameIndexes.length === 0 || frameIndexes.length > SAMPLE_COUNT || frameIndexes.some((index) => !Number.isSafeInteger(index) || index < 0)) {
      throw new AnalysisError('INVALID_SAMPLING_INPUT', '抽样帧索引无效。');
    }
    if (activeCount >= maxConcurrent) throw new AnalysisError('ANALYSIS_BUSY', '分析资源暂时繁忙，请稍后重试。', 429);
    activeCount += 1;
    const selectedFrames = frameIndexes.map((index) => `eq(n,${index})`).join('+');
    const filter = `select='${selectedFrames}',scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=decrease,pad=${WIDTH}:${HEIGHT}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=rgb24`;
    const args = ['-hide_banner', '-loglevel', 'error', '-i', filePath, '-an', '-vf', filter, '-map', '0:v:0', '-vsync', '0', '-frames:v', String(frameIndexes.length), '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'];
    try {
      return await new Promise((resolve, reject) => {
        let child;
        try {
          child = spawnProcess(ffmpeg, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        } catch (error) {
          reject(new AnalysisError('ANALYZER_START_FAILED', '无法启动媒体分析器。', 503));
          return;
        }
        const chunks = [];
        let outputBytes = 0;
        let timedOut = false;
        let forceKillTimer = null;
        const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
        const abort = () => {
          child.kill('SIGTERM');
          forceKillTimer = setTimeout(() => child.kill('SIGKILL'), 500);
          forceKillTimer.unref?.();
        };
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) abort();
        child.stdout.on('data', (chunk) => {
          outputBytes += chunk.length;
          if (outputBytes > MAX_OUTPUT_BYTES) { child.kill('SIGKILL'); return; }
          chunks.push(chunk);
        });
        child.stderr.resume();
        child.once('error', () => {
          clearTimeout(timer); clearTimeout(forceKillTimer); signal?.removeEventListener('abort', abort);
          reject(new AnalysisError('ANALYZER_START_FAILED', '无法启动媒体分析器。', 503));
        });
        child.once('close', (code, closeSignal) => {
          clearTimeout(timer); clearTimeout(forceKillTimer); signal?.removeEventListener('abort', abort);
          if (signal?.aborted) return reject(new AnalysisError('ANALYSIS_CANCELLED', '媒体分析已取消。', 409));
          if (timedOut) return reject(new AnalysisError('ANALYSIS_TIMEOUT', '媒体分析超过时间限制。', 408));
          if (outputBytes > MAX_OUTPUT_BYTES) return reject(new AnalysisError('ANALYSIS_OUTPUT_LIMIT', '分析输出超过固定采样上限。', 422));
          if (code !== 0 || closeSignal) return reject(new AnalysisError('ANALYSIS_FAILED', '媒体无法解码或文件已损坏，无法完成抽样分析。'));
          const output = Buffer.concat(chunks);
          if (output.length % BYTES_PER_SAMPLE !== 0 || output.length === 0) return reject(new AnalysisError('INCOMPLETE_SAMPLES', '可用抽样帧不足或输出不完整。'));
          const frames = [];
          for (let offset = 0; offset < output.length; offset += BYTES_PER_SAMPLE) frames.push(measureFrame(output.subarray(offset, offset + BYTES_PER_SAMPLE)));
          resolve(frames);
        });
      });
    } finally { activeCount -= 1; }
  };
}
