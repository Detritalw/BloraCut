import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

export async function inspectBundleInventory(root, seenMembers) {
  const issues = [];
  const bundleEntries = await readdir(root, { withFileTypes: true });
  for (const entry of bundleEntries) {
    if (entry.name !== 'manifest.json' && entry.name !== 'project-store.json' && entry.name !== 'media') {
      issues.push({ code: 'UNEXPECTED_ROOT_ENTRY', path: entry.name });
    }
  }

  const mediaDir = path.join(root, 'media');
  const mediaDirInfo = await lstat(mediaDir).catch(() => null);
  if (!mediaDirInfo) issues.push({ code: 'MISSING_MEDIA_DIRECTORY', path: 'media' });
  else if (mediaDirInfo.isSymbolicLink() || !mediaDirInfo.isDirectory()) {
    issues.push({ code: 'UNSAFE_MEDIA_DIRECTORY', path: 'media' });
  }
  if (!mediaDirInfo?.isDirectory()) return issues;

  const stack = [mediaDir];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const relative = path.relative(root, full).split(path.sep).join('/');
      const info = await lstat(full);
      if (info.isSymbolicLink()) issues.push({ code: 'UNSAFE_MEDIA_ENTRY', path: relative });
      else if (info.isDirectory()) {
        issues.push({ code: 'UNEXPECTED_MEDIA_DIRECTORY', path: relative });
        stack.push(full);
      } else if (!info.isFile() || !seenMembers.has(relative)) {
        issues.push({ code: 'UNEXPECTED_MEDIA_ENTRY', path: relative });
      }
    }
  }
  return issues;
}
