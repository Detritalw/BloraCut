import path from 'node:path';
import { lstat, realpath, stat } from 'node:fs/promises';
import { BackupError } from './errors.js';

export function isWithin(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

export function safeMemberPath(bundleRoot, relativePath) {
  if (typeof relativePath !== 'string' || relativePath.length > 255 || relativePath.includes('\\') || path.posix.isAbsolute(relativePath)) throw new BackupError('INVALID_MANIFEST_PATH', 'Bundle manifest 路径无效。');
  const parts = relativePath.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) throw new BackupError('INVALID_MANIFEST_PATH', 'Bundle manifest 路径无效。');
  const resolved = path.resolve(bundleRoot, ...parts);
  if (!isWithin(bundleRoot, resolved) || resolved === bundleRoot) throw new BackupError('INVALID_MANIFEST_PATH', 'Bundle manifest 路径越界。');
  return resolved;
}

export async function resolveExistingDirectory(directory) {
  const resolved = path.resolve(directory);
  const info = await lstat(resolved).catch(() => null);
  if (info?.isSymbolicLink()) throw new BackupError('UNSAFE_SOURCE_ROOT', '备份源目录不可为符号链接。');
  const real = await stat(resolved).catch(() => null);
  if (!real?.isDirectory()) throw new BackupError('SOURCE_ROOT_MISSING', '备份源目录不存在或不是目录。');
  return realpath(resolved);
}
