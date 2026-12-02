import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { MediaError } from './errors.js';

export function createMediaImporter({ root, maxBytes, probe, types }) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new TypeError('maxBytes must be a positive safe integer');
  return async function importStream({ request, filename }) {
    if (!request || typeof request[Symbol.asyncIterator] !== 'function') throw new MediaError('INVALID_UPLOAD_STREAM', '上传请求流无效。', 400);
    const safeName = path.basename(String(filename ?? '')).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 180);
    const extension = path.extname(safeName).toLowerCase();
    const type = types.get(extension);
    if (!type) throw new MediaError('UNSUPPORTED_EXTENSION', '目前仅支持常见视频/音频扩展名。', 415);
    await mkdir(root, { recursive: true, mode: 0o700 });
    const assetId = `ast_${randomUUID()}`;
    const filenameOnDisk = `${assetId}${extension}`;
    const filePath = path.join(root, filenameOnDisk);
    const output = createWriteStream(filePath, { flags: 'wx', mode: 0o600 });
    let bytes = 0;
    let uploadTooLarge = false;
    let invalidChunk = false;
    async function* validatedRequest() {
      for await (const chunk of request) {
        if (!Buffer.isBuffer(chunk) && !(chunk instanceof Uint8Array)) {
          invalidChunk = true;
          continue;
        }
        if (uploadTooLarge || invalidChunk) continue;
        if (chunk.byteLength > maxBytes - bytes) {
          uploadTooLarge = true;
          continue;
        }
        bytes += chunk.byteLength;
        yield Buffer.from(chunk);
      }
    }
    try {
      await pipeline(validatedRequest(), output);
      if (invalidChunk) throw new MediaError('INVALID_UPLOAD_STREAM', '上传内容必须是二进制数据。', 400);
      if (uploadTooLarge) throw new MediaError('UPLOAD_TOO_LARGE', `文件超过 ${maxBytes} 字节限制。`, 413);
      if (bytes === 0) throw new MediaError('EMPTY_UPLOAD', '上传文件为空。', 400);
      const metadata = await probe(filePath);
      const detectedKind = metadata.streams.some((stream) => stream.kind === 'video') ? 'video' : 'audio';
      if (detectedKind !== type.kind) throw new MediaError('MEDIA_TYPE_MISMATCH', '文件扩展名与实际媒体内容类型不匹配。', 415);
      return { assetId, displayName: safeName || `media${extension}`, kind: type.kind, mimeType: type.mime, byteSize: bytes, storageName: filenameOnDisk, status: 'ready', ...metadata };
    } catch (error) {
      await rm(filePath, { force: true }).catch(() => {});
      if (error instanceof MediaError) throw error;
      if (output.errored) throw new MediaError('MEDIA_WRITE_FAILED', '媒体文件写入失败。', 500);
      throw error;
    }
  };
}
