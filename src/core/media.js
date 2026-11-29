import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, rm } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const TYPES = new Map([
  ['.mp4', { mime: 'video/mp4', kind: 'video' }],
  ['.mov', { mime: 'video/quicktime', kind: 'video' }],
  ['.webm', { mime: 'video/webm', kind: 'video' }],
  ['.mkv', { mime: 'video/x-matroska', kind: 'video' }],
  ['.mp3', { mime: 'audio/mpeg', kind: 'audio' }],
  ['.wav', { mime: 'audio/wav', kind: 'audio' }],
  ['.m4a', { mime: 'audio/mp4', kind: 'audio' }],
  ['.ogg', { mime: 'audio/ogg', kind: 'audio' }],
]);

export class MediaError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

export function createMediaService({ root = process.env.BLORACUT_MEDIA_DIR ?? path.resolve('data/media'), ffprobe = process.env.FFPROBE_PATH ?? 'ffprobe', maxBytes = 100 * 1024 * 1024, probeTimeoutMs = 12_000 } = {}) {
  const absoluteRoot = path.resolve(root);

  async function probe(filePath) {
    const child = spawn(ffprobe, ['-v', 'error', '-show_entries', 'format=duration,format_name:stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels', '-of', 'json', filePath], { shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    let outputExceeded = false;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; if (stdout.length > 64_000) { outputExceeded = true; child.kill('SIGKILL'); } });
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4096); });
    const timer = setTimeout(() => child.kill('SIGKILL'), probeTimeoutMs);
    try {
      const [code] = await once(child, 'close');
      if (outputExceeded) throw new MediaError('MEDIA_PROBE_OUTPUT_LIMIT', '媒体探测器输出超出安全限制。', 422);
      if (code !== 0) throw new MediaError('MEDIA_PROBE_FAILED', `无法识别媒体文件。${stderr.slice(0, 300)}`, 422);
      let result;
      try { result = JSON.parse(stdout); } catch { throw new MediaError('MEDIA_PROBE_FAILED', '媒体探测器返回了无效数据。', 422); }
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
    } finally { clearTimeout(timer); }
  }

  return {
    maxBytes,
    async importStream({ request, filename }) {
      const safeName = path.basename(String(filename ?? '')).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 180);
      const extension = path.extname(safeName).toLowerCase();
      const type = TYPES.get(extension);
      if (!type) throw new MediaError('UNSUPPORTED_EXTENSION', '目前仅支持常见视频/音频扩展名。', 415);
      await mkdir(absoluteRoot, { recursive: true, mode: 0o700 });
      const assetId = `ast_${randomUUID()}`;
      const filenameOnDisk = `${assetId}${extension}`;
      const filePath = path.join(absoluteRoot, filenameOnDisk);
      const output = createWriteStream(filePath, { flags: 'wx', mode: 0o600 });
      // Surface open/disk/write failures as rejections instead of unhandled
      // 'error' events; the catch path still destroys/closes before unlinking.
      let writeFailure = null;
      output.on('error', (error) => { writeFailure ??= error; });
      const failIfWriteBroken = () => { if (writeFailure) throw new MediaError('MEDIA_WRITE_FAILED', '媒体文件写入失败。', 500); };
      let bytes = 0;
      try {
        for await (const chunk of request) {
          bytes += chunk.length;
          if (bytes > maxBytes) throw new MediaError('UPLOAD_TOO_LARGE', `文件超过 ${maxBytes} 字节限制。`, 413);
          failIfWriteBroken();
          if (!output.write(chunk)) {
            // Wait for drain OR terminal close/error so a disk failure cannot
            // leave this await hanging forever on a 'drain' that never comes.
            await new Promise((resolve) => {
              const done = () => { output.off('drain', done); output.off('close', done); output.off('error', done); resolve(); };
              output.once('drain', done); output.once('close', done); output.once('error', done);
            });
            failIfWriteBroken();
          }
        }
        failIfWriteBroken();
        output.end();
        await once(output, 'close');
        if (bytes === 0) throw new MediaError('EMPTY_UPLOAD', '上传文件为空。', 400);
        const metadata = await probe(filePath);
        const detectedKind = metadata.streams.some((stream) => stream.kind === 'video') ? 'video' : 'audio';
        if (detectedKind !== type.kind) throw new MediaError('MEDIA_TYPE_MISMATCH', '文件扩展名与实际媒体内容类型不匹配。', 415);
        return { assetId, displayName: safeName || `media${extension}`, kind: type.kind, mimeType: type.mime, byteSize: bytes, storageName: filenameOnDisk, status: 'ready', ...metadata };
      } catch (error) {
        // Destroy first, then wait for the stream to fully close before unlinking;
        // otherwise a mid-write failure (e.g. UPLOAD_TOO_LARGE) can flush pending
        // writes after rm and leak a partial upload on disk.
        output.destroy();
        if (!output.closed) await once(output, 'close').catch(() => {});
        await rm(filePath, { force: true }).catch(() => {});
        throw error;
      }
    },
    async openAsset(storageName) {
      if (typeof storageName !== 'string' || !/^ast_[a-f0-9-]+\.(mp4|mov|webm|mkv|mp3|wav|m4a|ogg)$/.test(storageName)) throw new MediaError('INVALID_ASSET', '素材引用无效。', 404);
      const resolved = path.resolve(absoluteRoot, storageName);
      if (path.dirname(resolved) !== absoluteRoot) throw new MediaError('INVALID_ASSET', '素材引用无效。', 404);
      const handle = await open(resolved, 'r').catch(() => null);
      if (!handle) throw new MediaError('ASSET_FILE_NOT_FOUND', '素材文件不存在。', 404);
      return { handle, filePath: resolved, stats: await handle.stat(), extension: path.extname(storageName).toLowerCase() };
    },
    async removeAsset(storageName) {
      if (typeof storageName === 'string' && path.basename(storageName) === storageName) await rm(path.join(absoluteRoot, storageName), { force: true });
    },
    async inspectFile(filePath) { return probe(filePath); },
  };
}

export { TYPES as supportedMediaTypes };
