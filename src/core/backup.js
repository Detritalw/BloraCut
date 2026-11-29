import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, open, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

export const BACKUP_FORMAT_VERSION = 1;
export const DEFAULT_BACKUP_LIMITS = Object.freeze({ maxMembers: 5000, maxFileBytes: 2 * 1024 ** 3, maxStoreBytes: 32 * 1024 ** 2, maxTotalBytes: 4 * 1024 ** 3, maxManifestBytes: 1024 * 1024 });
const STORAGE_NAME = /^ast_[a-f0-9-]+\.(mp4|mov|webm|mkv|mp3|wav|m4a|ogg)$/;
const clone = (value) => structuredClone(value);

export class BackupError extends Error {
  constructor(code, message, details) { super(message); this.code = code; this.details = details; }
}

function isWithin(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function validateStore(document) {
  if (!document || ![0, 1].includes(document.schemaVersion) || !Array.isArray(document.projects) || (document.schemaVersion === 1 && !Array.isArray(document.jobs))) throw new BackupError('INVALID_STORE', '项目 store 结构或 schemaVersion 无效。');
  const projects = document.projects;
  const seenAssets = new Set();
  const assets = [];
  for (const project of projects) {
    if (!project || typeof project.projectId !== 'string' || !Array.isArray(project.assets)) throw new BackupError('INVALID_STORE', '项目或素材列表结构无效。');
    for (const asset of project.assets) {
      if (!asset || typeof asset.assetId !== 'string') throw new BackupError('INVALID_STORE', 'Asset ID 无效。');
      if (seenAssets.has(asset.assetId)) throw new BackupError('DUPLICATE_ASSET_ID', '项目数据包含重复 assetId。', { assetId: asset.assetId });
      seenAssets.add(asset.assetId);
      if (!asset.storageName) { assets.push({ projectId: project.projectId, assetId: asset.assetId, status: 'unresolved-metadata-only' }); continue; }
      if (typeof asset.storageName !== 'string' || !STORAGE_NAME.test(asset.storageName) || path.basename(asset.storageName) !== asset.storageName) throw new BackupError('INVALID_STORAGE_REFERENCE', '项目包含不安全的媒体存储引用。', { projectId: project.projectId, assetId: asset.assetId });
      assets.push({ projectId: project.projectId, assetId: asset.assetId, storageName: asset.storageName, status: 'referenced' });
    }
  }
  return assets;
}

async function regularFile(filePath, displayPath) {
  const linkInfo = await lstat(filePath).catch(() => null);
  if (!linkInfo) throw new BackupError('SOURCE_MISSING', '备份源文件不存在。', { member: displayPath });
  if (linkInfo.isSymbolicLink() || !linkInfo.isFile()) throw new BackupError('UNSAFE_SOURCE_TYPE', '备份只支持普通文件，拒绝符号链接或特殊文件。', { member: displayPath });
  const handle = await open(filePath, 'r');
  const opened = await handle.stat();
  if (!opened.isFile() || opened.dev !== linkInfo.dev || opened.ino !== linkInfo.ino) {
    await handle.close();
    throw new BackupError('SOURCE_CHANGED', '备份源在打开前发生变化。', { member: displayPath });
  }
  return { handle, stat: opened };
}

async function copyAndHash(source, destination, relativePath, limits, total, expectedSourceStat) {
  const { handle, stat: before } = await regularFile(source, relativePath);
  if (expectedSourceStat && (before.dev !== expectedSourceStat.dev || before.ino !== expectedSourceStat.ino || before.size !== expectedSourceStat.size || before.mtimeMs !== expectedSourceStat.mtimeMs)) { await handle.close(); throw new BackupError('SOURCE_CHANGED', '备份前源文件已发生变化。', { member: relativePath }); }
  if (before.size > limits.maxFileBytes || total.value + before.size > limits.maxTotalBytes) {
    await handle.close();
    throw new BackupError('BACKUP_SIZE_LIMIT', '备份文件或总容量超出限制。', { member: relativePath });
  }
  const hash = createHash('sha256');
  let bytes = 0;
  const output = createWriteStream(destination, { flags: 'wx', mode: 0o600 });
  try {
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      bytes += chunk.length;
      if (bytes > limits.maxFileBytes || total.value + bytes > limits.maxTotalBytes) throw new BackupError('BACKUP_SIZE_LIMIT', '备份文件或总容量超出限制。', { member: relativePath });
      hash.update(chunk);
      if (!output.write(chunk)) await new Promise((resolve, reject) => { output.once('drain', resolve); output.once('error', reject); });
    }
    output.end();
    await new Promise((resolve, reject) => { output.once('close', resolve); output.once('error', reject); });
    const afterHandle = await handle.stat();
    const afterPath = await lstat(source);
    if (bytes !== before.size || afterHandle.dev !== before.dev || afterHandle.ino !== before.ino || afterHandle.size !== before.size || afterHandle.mtimeMs !== before.mtimeMs || afterPath.isSymbolicLink() || afterPath.dev !== before.dev || afterPath.ino !== before.ino || afterPath.size !== before.size || afterPath.mtimeMs !== before.mtimeMs) throw new BackupError('SOURCE_CHANGED', '备份期间源文件发生变化。', { member: relativePath });
    total.value += bytes;
    return { path: relativePath, size: bytes, sha256: hash.digest('hex') };
  } catch (error) {
    output.destroy();
    await rm(destination, { force: true }).catch(() => {});
    throw error;
  } finally { await handle.close().catch(() => {}); }
}

function safeMemberPath(bundleRoot, relativePath) {
  if (typeof relativePath !== 'string' || relativePath.length > 255 || relativePath.includes('\\') || path.posix.isAbsolute(relativePath)) throw new BackupError('INVALID_MANIFEST_PATH', 'Bundle manifest 路径无效。');
  const parts = relativePath.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) throw new BackupError('INVALID_MANIFEST_PATH', 'Bundle manifest 路径无效。');
  const resolved = path.resolve(bundleRoot, ...parts);
  if (!isWithin(bundleRoot, resolved) || resolved === bundleRoot) throw new BackupError('INVALID_MANIFEST_PATH', 'Bundle manifest 路径越界。');
  return resolved;
}

async function resolveExistingDirectory(directory) {
  const resolved = path.resolve(directory);
  const info = await lstat(resolved).catch(() => null);
  if (info?.isSymbolicLink()) throw new BackupError('UNSAFE_SOURCE_ROOT', '备份源目录不可为符号链接。');
  const real = await stat(resolved).catch(() => null);
  if (!real?.isDirectory()) throw new BackupError('SOURCE_ROOT_MISSING', '备份源目录不存在或不是目录。');
  return realpath(resolved);
}

async function inventoryMedia(root, limits) {
  const files = [];
  const directories = [root];
  const seenDirectories = new Set();
  while (directories.length) {
    const current = directories.pop();
    const info = await lstat(current);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new BackupError('UNSAFE_MEDIA_ENTRY', '媒体目录包含 symlink 或非普通目录。');
    const real = await realpath(current);
    if (!isWithin(root, real) || seenDirectories.has(real)) throw new BackupError('UNSAFE_MEDIA_ENTRY', '媒体目录结构越界或存在循环。');
    seenDirectories.add(real);
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      const entryInfo = await lstat(full);
      if (entryInfo.isSymbolicLink()) throw new BackupError('UNSAFE_MEDIA_ENTRY', '媒体目录包含符号链接。', { name: entry.name });
      if (entryInfo.isDirectory()) directories.push(full);
      else if (entryInfo.isFile()) files.push(path.relative(root, full));
      else throw new BackupError('UNSAFE_MEDIA_ENTRY', '媒体目录包含非普通文件。', { name: entry.name });
      if (files.length + directories.length > limits.maxMembers * 4) throw new BackupError('BACKUP_MEMBER_LIMIT', '媒体目录条目过多。');
    }
  }
  return files;
}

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
  const dataSource = await regularFile(sourceData, 'project-store.json');
  if (dataSource.stat.size > limits.maxStoreBytes) { await dataSource.handle.close(); throw new BackupError('STORE_TOO_LARGE', '项目 store 超出专用元数据上限。'); }
  const dataBytes = await dataSource.handle.readFile();
  await dataSource.handle.close();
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
    const source = await regularFile(filePath, `media/${asset.storageName}`);
    mediaSources.push({ ...asset, filePath, size: source.stat.size, sourceStat: { dev: source.stat.dev, ino: source.stat.ino, size: source.stat.size, mtimeMs: source.stat.mtimeMs } });
    await source.handle.close();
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
      if (current && !current.isSymbolicLink() && current.dev === ownedTargetStat.dev && current.ino === ownedTargetStat.ino) await rm(target, { recursive: true, force: true }).catch(() => {});
    }
    throw error;
  }
}

export async function verifyBackup({ bundlePath, limits: overrides = {} } = {}) {
  if (typeof bundlePath !== 'string' || !bundlePath.trim()) throw new BackupError('BUNDLE_REQUIRED', '必须指定备份目录。');
  const limits = { ...DEFAULT_BACKUP_LIMITS, ...overrides };
  const root = path.resolve(bundlePath);
  const rootInfo = await lstat(root).catch(() => null);
  if (!rootInfo?.isDirectory() || rootInfo.isSymbolicLink()) throw new BackupError('INVALID_BUNDLE_ROOT', '备份路径必须是普通目录。');
  const manifestPath = path.join(root, 'manifest.json');
  const manifestInfo = await lstat(manifestPath).catch(() => null);
  if (!manifestInfo?.isFile() || manifestInfo.isSymbolicLink() || manifestInfo.size > limits.maxManifestBytes) throw new BackupError('INVALID_MANIFEST', 'Manifest 缺失、非普通文件或超出大小限制。');
  let manifest;
  try { manifest = JSON.parse(await readFile(manifestPath, 'utf8')); } catch { throw new BackupError('INVALID_MANIFEST', 'Manifest 不是有效 JSON。'); }
  if (manifest.format !== 'bloracut-local-backup' || manifest.formatVersion !== BACKUP_FORMAT_VERSION || !Array.isArray(manifest.files) || !Array.isArray(manifest.assets)) throw new BackupError('UNSUPPORTED_BACKUP_FORMAT', '备份格式版本或结构不受支持。');
  if (manifest.files.length > limits.maxMembers) throw new BackupError('BACKUP_MEMBER_LIMIT', 'Manifest 成员数量超出限制。');
  if (!manifest.assets.every((asset) => asset && typeof asset.projectId === 'string' && typeof asset.assetId === 'string' && ['referenced', 'unresolved-metadata-only'].includes(asset.status))) throw new BackupError('INVALID_MANIFEST', 'Manifest asset inventory 无效。');
  const issues = [];
  const seen = new Set();
  let totalBytes = manifestInfo.size;
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== 'string' || !Number.isSafeInteger(entry.size) || entry.size < 0 || !/^[a-f0-9]{64}$/.test(entry.sha256) || !['metadata', 'media'].includes(entry.category)) { issues.push({ code: 'INVALID_ENTRY', path: String(entry?.path ?? '') }); continue; }
    if (seen.has(entry.path)) { issues.push({ code: 'DUPLICATE_MEMBER', path: entry.path }); continue; }
    seen.add(entry.path);
    if ((entry.category === 'metadata' && entry.path !== 'project-store.json') || (entry.category === 'media' && !/^media\/ast_[a-f0-9-]+\.(mp4|mov|webm|mkv|mp3|wav|m4a|ogg)$/.test(entry.path))) { issues.push({ code: 'INVALID_MEMBER_NAME', path: entry.path }); continue; }
    const source = safeMemberPath(root, entry.path);
    const fileInfo = await lstat(source).catch(() => null);
    if (!fileInfo) { issues.push({ code: 'MISSING_MEMBER', path: entry.path }); continue; }
    if (fileInfo.isSymbolicLink() || !fileInfo.isFile()) { issues.push({ code: 'UNSAFE_MEMBER', path: entry.path }); continue; }
    if (fileInfo.size !== entry.size) { issues.push({ code: 'SIZE_MISMATCH', path: entry.path }); continue; }
    if (entry.size > limits.maxFileBytes) { issues.push({ code: 'FILE_TOO_LARGE', path: entry.path }); continue; }
    totalBytes += entry.size;
    if (totalBytes > limits.maxTotalBytes) { issues.push({ code: 'TOTAL_TOO_LARGE', path: entry.path }); break; }
    const digest = createHash('sha256');
    for await (const chunk of createReadStream(source)) digest.update(chunk);
    if (digest.digest('hex') !== entry.sha256) issues.push({ code: 'HASH_MISMATCH', path: entry.path });
  }
  if (!seen.has('project-store.json')) issues.push({ code: 'MISSING_METADATA_MEMBER', path: 'project-store.json' });
  const bundleEntries = await readdir(root, { withFileTypes: true });
  for (const entry of bundleEntries) if (entry.name !== 'manifest.json' && entry.name !== 'project-store.json' && entry.name !== 'media') issues.push({ code: 'UNEXPECTED_ROOT_ENTRY', path: entry.name });
  const mediaDir = path.join(root, 'media');
  const mediaDirInfo = await lstat(mediaDir).catch(() => null);
  if (!mediaDirInfo) issues.push({ code: 'MISSING_MEDIA_DIRECTORY', path: 'media' });
  else if (mediaDirInfo.isSymbolicLink() || !mediaDirInfo.isDirectory()) issues.push({ code: 'UNSAFE_MEDIA_DIRECTORY', path: 'media' });
  if (mediaDirInfo?.isDirectory()) {
    const stack = [mediaDir];
    while (stack.length) {
      const current = stack.pop();
      for (const entry of await readdir(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        const relative = path.relative(root, full).split(path.sep).join('/');
        const info = await lstat(full);
        if (info.isSymbolicLink()) issues.push({ code: 'UNSAFE_MEDIA_ENTRY', path: relative });
        else if (info.isDirectory()) { issues.push({ code: 'UNEXPECTED_MEDIA_DIRECTORY', path: relative }); stack.push(full); }
        else if (!info.isFile() || !seen.has(relative)) issues.push({ code: 'UNEXPECTED_MEDIA_ENTRY', path: relative });
      }
    }
  }
  const metadataEntry = manifest.files.find((entry) => entry?.path === 'project-store.json');
  if (metadataEntry) {
    try {
      if (metadataEntry.size > limits.maxStoreBytes) throw new BackupError('STORE_TOO_LARGE', '备份项目 store 超出专用元数据上限。');
      const document = JSON.parse(await readFile(safeMemberPath(root, metadataEntry.path), 'utf8'));
      const allAssetRefs = validateStore(document);
      const assetKey = (asset) => `${asset.projectId}\0${asset.assetId}\0${asset.storageName ?? ''}\0${asset.status}`;
      const sourceAssets = new Set(allAssetRefs.map(assetKey));
      const manifestAssets = new Set(manifest.assets.map(assetKey));
      if (sourceAssets.size !== manifestAssets.size || [...sourceAssets].some((key) => !manifestAssets.has(key))) issues.push({ code: 'ASSET_MANIFEST_MISMATCH', path: 'manifest.json' });
      const assetRefs = allAssetRefs.filter((asset) => asset.status === 'referenced');
      const manifestRefs = manifest.assets.filter((asset) => asset.status === 'referenced');
      const expectedMembers = new Set(assetRefs.map((asset) => `media/${asset.storageName}`));
      const listedMedia = manifest.files.filter((file) => file.category === 'media');
      const listedMembers = new Set(listedMedia.map((file) => file.path));
      for (const member of expectedMembers) if (!listedMembers.has(member)) issues.push({ code: 'REFERENCED_MEDIA_NOT_LISTED', path: member });
      for (const member of listedMembers) if (!expectedMembers.has(member)) issues.push({ code: 'UNREFERENCED_MEDIA_MEMBER', path: member });
      const referenceKey = (asset) => `${asset.projectId}\0${asset.assetId}\0${asset.storageName}`;
      const expectedReferences = new Set(assetRefs.map(referenceKey));
      const listedReferences = new Set(listedMedia.map((file) => referenceKey(file)));
      for (const reference of expectedReferences) if (!listedReferences.has(reference)) issues.push({ code: 'ASSET_MANIFEST_MISMATCH', path: 'manifest.json' });
      for (const reference of listedReferences) if (!expectedReferences.has(reference)) issues.push({ code: 'ASSET_MANIFEST_MISMATCH', path: 'manifest.json' });
      if (manifestRefs.length !== assetRefs.length) issues.push({ code: 'ASSET_MANIFEST_MISMATCH', path: 'manifest.json' });
    } catch (error) { issues.push({ code: error instanceof BackupError ? error.code : 'INVALID_PROJECT_JSON', path: 'project-store.json' }); }
  }
  return { ok: issues.length === 0, formatVersion: manifest.formatVersion, projectCount: manifest.assets ? new Set(manifest.assets.map((asset) => asset.projectId)).size : 0, assetCount: manifest.assets?.length ?? 0, fileCount: manifest.files.length, totalBytes, issues };
}

export async function previewBackup(options) {
  const result = await verifyBackup(options);
  if (!result.ok) return { ...result, preview: null };
  const root = path.resolve(options.bundlePath);
  const metadata = JSON.parse(await readFile(path.join(root, 'project-store.json'), 'utf8'));
  return { ...result, preview: { schemaVersion: metadata.schemaVersion, projects: metadata.projects.map((project) => ({ projectId: project.projectId, name: project.name, revision: project.revision, assetCount: project.assets.length })), assets: metadata.projects.flatMap((project) => project.assets.map((asset) => ({ projectId: project.projectId, assetId: asset.assetId, displayName: asset.displayName, kind: asset.kind, hasFile: Boolean(asset.storageName) }))) } };
}
