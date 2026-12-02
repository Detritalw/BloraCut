import { lstat, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { BackupError } from './errors.js';
import { isWithin } from './paths.js';

export async function inventoryMedia(root, limits) {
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
