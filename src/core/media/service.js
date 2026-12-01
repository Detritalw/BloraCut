import { open, rm } from 'node:fs/promises';
import path from 'node:path';
import { MediaError } from './errors.js';
import { probeMedia } from './probe.js';
import { createMediaImporter } from './upload.js';
import { MEDIA_TYPES, MEDIA_STORAGE_NAME } from './types.js';

export function createMediaService({ root = process.env.BLORACUT_MEDIA_DIR ?? path.resolve('data/media'), ffprobe = process.env.FFPROBE_PATH ?? 'ffprobe', maxBytes = 100 * 1024 * 1024, probeTimeoutMs = 12_000 } = {}) {
  const absoluteRoot = path.resolve(root);

  async function probe(filePath) {
    return probeMedia(filePath, { ffprobe, timeoutMs: probeTimeoutMs });
  }
  const importStream = createMediaImporter({ root: absoluteRoot, maxBytes, probe, types: MEDIA_TYPES });

  return {
    maxBytes,
    supportsFilename(filename) {
      return typeof filename === 'string' && MEDIA_TYPES.has(path.extname(filename).toLowerCase());
    },
    importStream,
    async openAsset(storageName) {
      if (typeof storageName !== 'string' || !MEDIA_STORAGE_NAME.test(storageName)) throw new MediaError('INVALID_ASSET', '素材引用无效。', 404);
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
