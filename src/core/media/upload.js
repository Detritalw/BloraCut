import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { once } from 'node:events';
import path from 'node:path';
import { MediaError } from './errors.js';

export function createMediaImporter({ root, maxBytes, probe, types }) {
  return async function importStream({ request, filename }) {
    const safeName = path.basename(String(filename ?? '')).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 180);
    const extension = path.extname(safeName).toLowerCase();
    const type = types.get(extension);
    if (!type) throw new MediaError('UNSUPPORTED_EXTENSION', '目前仅支持常见视频/音频扩展名。', 415);
    await mkdir(root, { recursive: true, mode: 0o700 });
    const assetId = `ast_${randomUUID()}`;
    const filenameOnDisk = `${assetId}${extension}`;
    const filePath = path.join(root, filenameOnDisk);
    const output = createWriteStream(filePath, { flags: 'wx', mode: 0o600 });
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
      output.destroy();
      if (!output.closed) await once(output, 'close').catch(() => {});
      await rm(filePath, { force: true }).catch(() => {});
      throw error;
    }
  };
}
