import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BackupError } from './errors.js';
import { copyAndHash, openRegularFile } from './copy.js';
import { isWithin, resolveExistingDirectory } from './paths.js';
import { validateStore } from './store-validation.js';
import { inventoryMedia } from './media-inventory.js';
import { BACKUP_FORMAT_VERSION, DEFAULT_BACKUP_LIMITS } from './format.js';

export { BACKUP_FORMAT_VERSION, DEFAULT_BACKUP_LIMITS } from './format.js';

export async function createBackup({ dataFile = process.env.BLORACUT_DATA_FILE ?? path.resolve('data/projects.json'), mediaRoot = process.env.BLORACUT_MEDIA_DIR ?? path.resolve('data/media'), renderRoot = process.env.BLORACUT_RENDER_DIR ?? path.resolve('data/renders'), destination, limits: overrides = {}, onCopy } = {}) {
  if (typeof destination !== 'string' || !destination.trim()) throw new BackupError('DESTINATION_REQUIRED', '必须指定新的备份目录。');
  const limits = { ...DEFAULT_BACKUP_LIMITS, ...overrides };
  const target = path.resolve(destination);
  const sourceData = path.resolve(dataFile);
  const sourceDataRoot = path.dirname(sourceData);
  const sourceMedia = await resolveExistingDirectory(mediaRoot);
  const sourceRender = path.resolve(renderRoot);
  const targetInfo = await lstat(target).catch(() => null);
  if (targetInfo) throw new BackupError('DESTINATION_EXISTS', '备份目标必须是不存在的新目录。');
  const parent = path.dirname(target);
  const parentInfo = await lstat(parent).catch(() => null);
  if (!parentInfo?.isDirectory() || parentInfo.isSymbolicLink()) throw new BackupError('INVALID_DESTINATION_PARENT', '备份目标的父目录必须是现有普通目录。');
  const realParent = await realpath(parent);
  const realTarget = path.join(realParent, path.basename(target));
  const realDataRoot = await realpath(sourceDataRoot);
  const realMediaRoot = sourceMedia;
  const realRenderRoot = await realpath(sourceRender).catch(() => sourceRender);
  for (const root of [realDataRoot, realMediaRoot, realRenderRoot]) if (isWithin(root, realTarget)) throw new BackupError('DESTINATION_INSIDE_SOURCE', '备份目标不能位于数据、媒体或渲染目录内。');
  if (isWithin(realTarget, sourceData) || isWithin(realTarget, realMediaRoot) || isWithin(realTarget, realRenderRoot)) throw new BackupError('DESTINATION_OVERLAPS_SOURCE', '备份目标不能包含任何数据源目录。');
  const dataSource = await openRegularFile(sourceData, 'project-store.json');
  let dataBytes;
  try {
    if (dataSource.stat.size > limits.maxStoreBytes) throw new BackupError('STORE_TOO_LARGE', '项目 store 超出专用元数据上限。');
    dataBytes = await dataSource.handle.readFile();
  } finally {
    await dataSource.handle.close().catch(() => {});
  }
  const initialDataHash = createHash('sha256').update(dataBytes).digest('hex');
  if (dataBytes.length > limits.maxFileBytes) throw new BackupError('BACKUP_SIZE_LIMIT', '项目 store 超出备份单文件限制。');
  let document;
  try { document = JSON.parse(dataBytes.toString('utf8')); } catch { throw new BackupError('INVALID_STORE', '项目 store 不是有效 JSON。'); }
  const assets = validateStore(document);
  const referenced = assets.filter((item) => item.status === 'referenced');
  if (referenced.length + 1 > limits.maxMembers) throw new BackupError('BACKUP_MEMBER_LIMIT', '备份文件数量超出限制。');
  const mediaInventory = await inventoryMedia(sourceMedia, limits);
  const referencedNames = new Set(referenced.map((asset) => asset.storageName));
  const orphanMedia = mediaInventory.filter((name) => !referencedNames.has(name));
  const mediaSources = [];
  for (const asset of referenced) {
    const filePath = path.resolve(sourceMedia, asset.storageName);
    if (!isWithin(sourceMedia, filePath) || path.dirname(filePath) !== sourceMedia) throw new BackupError('INVALID_STORAGE_REFERENCE', '素材引用越出媒体目录。', { assetId: asset.assetId });
    const source = await openRegularFile(filePath, `media/${asset.storageName}`);
    try {
      mediaSources.push({ ...asset, filePath, size: source.stat.size, sourceStat: { dev: source.stat.dev, ino: source.stat.ino, size: source.stat.size, mtimeMs: source.stat.mtimeMs } });
    } finally {
      await source.handle.close().catch(() => {});
    }
  }
  let knownTotal = dataBytes.length;
  for (const item of mediaSources) {
    if (item.size > limits.maxFileBytes || knownTotal + item.size > limits.maxTotalBytes) throw new BackupError('BACKUP_SIZE_LIMIT', '备份文件或总容量超出限制。', { assetId: item.assetId });
    knownTotal += item.size;
  }
  let ownedTargetStat = null;
  try {
    await mkdir(target, { mode: 0o700 });
    ownedTargetStat = await lstat(target);
    await mkdir(path.join(target, 'media'), { mode: 0o700 });
    const total = { value: 0 };
    const files = [];
    const metadataOut = path.join(target, 'project-store.json');
    const metadataWritten = await copyAndHash(sourceData, metadataOut, 'project-store.json', limits, total);
    if (metadataWritten.sha256 !== initialDataHash) throw new BackupError('SOURCE_CHANGED', '项目 store 在枚举媒体与备份之间发生变化。');
    files.push({ ...metadataWritten, category: 'metadata' });
    for (const item of mediaSources) {
      await onCopy?.(item);
      const relative = `media/${item.storageName}`;
      const copied = await copyAndHash(item.filePath, path.join(target, ...relative.split('/')), relative, limits, total, item.sourceStat);
      files.push({ ...copied, category: 'media', projectId: item.projectId, assetId: item.assetId, storageName: item.storageName });
    }
    const manifest = {
      format: 'bloracut-local-backup',
      formatVersion: BACKUP_FORMAT_VERSION,
      createdAt: new Date().toISOString(),
      sourceSchemaVersion: document.schemaVersion,
      files,
      assets: assets.map(({ projectId, assetId, storageName, status }) => ({ projectId, assetId, ...(storageName ? { storageName } : {}), status })),
      excluded: ['render outputs', 'unreferenced media files'],
      diagnostics: { metadataOnlyAssetCount: assets.filter((asset) => asset.status === 'unresolved-metadata-only').length, orphanMediaCount: orphanMedia.length },
      consistency: 'offline best-effort snapshot; stop BloraCut before backup; no cross-process lock',
    };
    const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2));
    if (manifestBytes.length > limits.maxManifestBytes || total.value + manifestBytes.length > limits.maxTotalBytes) throw new BackupError('BACKUP_SIZE_LIMIT', 'Manifest 或备份总容量超出限制。');
    const manifestTmp = path.join(target, `.manifest-${randomUUID()}.tmp`);
    await writeFile(manifestTmp, manifestBytes, { flag: 'wx', mode: 0o600 });
    await rename(manifestTmp, path.join(target, 'manifest.json'));
    return { destination: target, fileCount: files.length, totalBytes: total.value + manifestBytes.length, manifest };
  } catch (error) {
    if (ownedTargetStat) {
      const current = await lstat(target).catch(() => null);
      if (current && !current.isSymbolicLink() && current.dev === ownedTargetStat.dev && current.ino === ownedTargetStat.ino) {
        try {
          await rm(target, { recursive: true, force: true });
        } catch (cleanupError) {
          if (error instanceof BackupError) {
            error.details = { ...error.details, cleanupPath: target, cleanupError: cleanupError.message };
          } else {
            throw new BackupError('BACKUP_CLEANUP_FAILED', `备份失败且暂存目录清理失败：${cleanupError.message}`, { cleanupPath: target, cause: error.message });
          }
        }
      } else if (current) {
        if (error instanceof BackupError) error.details = { ...error.details, cleanupPath: target, cleanupSkipped: 'destination replaced after staging began' };
      }
    }
    throw error;
  }
}
