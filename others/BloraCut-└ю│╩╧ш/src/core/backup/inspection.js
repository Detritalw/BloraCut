import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { BackupError } from './errors.js';
import { safeMemberPath } from './paths.js';
import { validateManifestAssets } from './manifest-consistency.js';
import { inspectBundleInventory } from './bundle-inventory.js';
import { DEFAULT_BACKUP_LIMITS, BACKUP_FORMAT_VERSION } from './format.js';

export async function inspectBackup({ bundlePath, limits: overrides = {} } = {}) {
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
  issues.push(...await inspectBundleInventory(root, seen));
  const metadataEntry = manifest.files.find((entry) => entry?.path === 'project-store.json');
  if (metadataEntry) {
    try {
      if (metadataEntry.size > limits.maxStoreBytes) throw new BackupError('STORE_TOO_LARGE', '备份项目 store 超出专用元数据上限。');
      const document = JSON.parse(await readFile(safeMemberPath(root, metadataEntry.path), 'utf8'));
      issues.push(...validateManifestAssets(document, manifest));
    } catch (error) { issues.push({ code: error instanceof BackupError ? error.code : 'INVALID_PROJECT_JSON', path: 'project-store.json' }); }
  }
  return { ok: issues.length === 0, formatVersion: manifest.formatVersion, projectCount: manifest.assets ? new Set(manifest.assets.map((asset) => asset.projectId)).size : 0, assetCount: manifest.assets?.length ?? 0, fileCount: manifest.files.length, totalBytes, issues };
}
