import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { inspectBundleInventory } from '../src/core/backup/bundle-inventory.js';

test('bundle inventory detects unknown roots, nested media directories and unlisted files', async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'backup-inventory-'));
  context.after(() => import('node:fs/promises').then(({ rm }) => rm(root, { recursive: true, force: true })));
  await mkdir(path.join(root, 'media', 'nested'), { recursive: true });
  await writeFile(path.join(root, 'extra.txt'), 'unexpected');
  await writeFile(path.join(root, 'media', 'orphan.mp4'), 'orphan');
  await writeFile(path.join(root, 'media', 'nested', 'nested.mp4'), 'nested');

  const issues = await inspectBundleInventory(root, new Set());
  assert.ok(issues.some((issue) => issue.code === 'UNEXPECTED_ROOT_ENTRY' && issue.path === 'extra.txt'));
  assert.ok(issues.some((issue) => issue.code === 'UNEXPECTED_MEDIA_ENTRY' && issue.path === 'media/orphan.mp4'));
  assert.ok(issues.some((issue) => issue.code === 'UNEXPECTED_MEDIA_DIRECTORY' && issue.path === 'media/nested'));
});

test('bundle inventory rejects symbolic links in the media directory', async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'backup-inventory-'));
  context.after(() => import('node:fs/promises').then(({ rm }) => rm(root, { recursive: true, force: true })));
  await mkdir(path.join(root, 'media'));
  const target = path.join(root, 'outside.mp4');
  await writeFile(target, 'outside');
  await symlink(target, path.join(root, 'media', 'linked.mp4'));

  const issues = await inspectBundleInventory(root, new Set());
  assert.ok(issues.some((issue) => issue.code === 'UNSAFE_MEDIA_ENTRY' && issue.path === 'media/linked.mp4'));
});
