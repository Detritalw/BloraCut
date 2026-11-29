import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile, lstat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createBackup, verifyBackup, previewBackup, BackupError } from '../src/core/backup.js';

async function fixture(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-backup-'));
  const dataRoot = path.join(root, 'data');
  const mediaRoot = path.join(root, 'media');
  const renderRoot = path.join(root, 'renders');
  const outputParent = path.join(root, 'backups');
  await Promise.all([mkdir(dataRoot), mkdir(mediaRoot), mkdir(renderRoot), mkdir(outputParent)]);
  const storageName = `ast_${randomUUID()}.mp4`;
  const mediaPath = path.join(mediaRoot, storageName);
  const mediaBytes = Buffer.from('synthetic-video-payload');
  await writeFile(mediaPath, mediaBytes);
  const store = {
    schemaVersion: 1,
    projects: [{ projectId: 'prj_one', name: 'One', revision: 2, assets: [
      { assetId: storageName.slice(0, -4), kind: 'video', displayName: 'video.mp4', status: 'ready', storageName },
      { assetId: 'ast_meta-only', kind: 'video', displayName: 'external metadata', status: 'registered' },
    ], timeline: { tracks: [] } }],
    jobs: [],
  };
  const dataFile = path.join(dataRoot, 'projects.json');
  await writeFile(dataFile, JSON.stringify(store));
  await writeFile(path.join(renderRoot, 'render-result.mp4'), 'render excluded');
  try { await run({ root, dataRoot, mediaRoot, renderRoot, outputParent, dataFile, storageName, mediaPath, mediaBytes }); }
  finally { await rm(root, { recursive: true, force: true }); }
}

function options(f, destination) { return { dataFile: f.dataFile, mediaRoot: f.mediaRoot, renderRoot: f.renderRoot, destination }; }

test('creates a hashed bundle of project JSON and referenced media, excludes renders and verifies read-only', async () => {
  await fixture(async (f) => {
    const destination = path.join(f.outputParent, 'snapshot');
    const created = await createBackup(options(f, destination));
    assert.equal(created.fileCount, 2);
    assert.equal(created.manifest.diagnostics.metadataOnlyAssetCount, 1);
    assert.equal(created.manifest.diagnostics.orphanMediaCount, 0);
    assert.equal(created.manifest.excluded.includes('render outputs'), true);
    assert.deepEqual((await readdir(destination)).sort(), ['manifest.json', 'media', 'project-store.json']);
    assert.deepEqual(await readdir(path.join(destination, 'media')), [f.storageName]);
    const beforeManifest = await readFile(path.join(destination, 'manifest.json'));
    const verified = await verifyBackup({ bundlePath: destination });
    assert.equal(verified.ok, true, JSON.stringify(verified.issues));
    const preview = await previewBackup({ bundlePath: destination });
    assert.equal(preview.preview.projects[0].projectId, 'prj_one');
    assert.deepEqual(await readFile(path.join(destination, 'manifest.json')), beforeManifest);
    assert.deepEqual(await readFile(f.mediaPath), f.mediaBytes);
    assert.equal((await readdir(f.renderRoot)).includes('render-result.mp4'), true);
  });
});

test('refuses preexisting, nested, symlink and oversized destinations without modifying source', async () => {
  await fixture(async (f) => {
    const existing = path.join(f.outputParent, 'exists'); await mkdir(existing);
    await assert.rejects(createBackup(options(f, existing)), { code: 'DESTINATION_EXISTS' });
    await assert.rejects(createBackup(options(f, path.join(f.mediaRoot, 'backup'))), { code: 'DESTINATION_INSIDE_SOURCE' });
    await assert.rejects(createBackup(options(f, path.join(f.renderRoot, 'backup'))), { code: 'DESTINATION_INSIDE_SOURCE' });
    const link = path.join(f.outputParent, 'link'); await symlink(existing, link);
    await assert.rejects(createBackup(options(f, link)), { code: 'DESTINATION_EXISTS' });
    await assert.rejects(createBackup({ ...options(f, path.join(f.outputParent, 'too-large')), limits: { maxTotalBytes: 10 } }), { code: 'BACKUP_SIZE_LIMIT' });
    assert.deepEqual(await readFile(f.mediaPath), f.mediaBytes);
  });
});

test('fails missing referenced media and cleans only its staging directory', async () => {
  await fixture(async (f) => {
    await rm(f.mediaPath);
    const destination = path.join(f.outputParent, 'missing');
    await assert.rejects(createBackup(options(f, destination)), { code: 'SOURCE_MISSING' });
    assert.equal(await lstat(destination).then(() => true, () => false), false);
    assert.equal((await readdir(f.outputParent)).length, 0);
  });
});

test('detects source mutation during snapshot and removes partial bundle', async () => {
  await fixture(async (f) => {
    const destination = path.join(f.outputParent, 'racy');
    await assert.rejects(createBackup({ ...options(f, destination), onCopy: async () => writeFile(f.mediaPath, 'changed-after-inventory') }), { code: 'SOURCE_CHANGED' });
    assert.equal(await lstat(destination).then(() => true, () => false), false);
    assert.equal((await readdir(f.outputParent)).length, 0);
  });
});

test('verify detects tampered payload, path traversal and invalid manifest without modifying bundle', async () => {
  await fixture(async (f) => {
    const destination = path.join(f.outputParent, 'tamper');
    await createBackup(options(f, destination));
    const target = path.join(destination, 'media', f.storageName);
    await writeFile(target, 'tampered');
    const result = await verifyBackup({ bundlePath: destination });
    assert.equal(result.ok, false);
    assert.equal(result.issues.some((issue) => ['SIZE_MISMATCH', 'HASH_MISMATCH'].includes(issue.code)), true);
    const manifestPath = path.join(destination, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    manifest.files.push({ path: '../escape', size: 0, sha256: '0'.repeat(64), category: 'media' });
    await writeFile(manifestPath, JSON.stringify(manifest));
    const invalidManifest = await verifyBackup({ bundlePath: destination });
    assert.equal(invalidManifest.ok, false);
    assert.equal(invalidManifest.issues.some((issue) => ['INVALID_MEMBER_NAME', 'INVALID_MANIFEST_PATH'].includes(issue.code)), true);
    assert.equal((await readdir(f.mediaRoot)).includes(f.storageName), true);
  });
});

test('rejects symlinked referenced media before creating bundle', async () => {
  await fixture(async (f) => {
    const elsewhere = path.join(f.root, 'outside.mp4'); await writeFile(elsewhere, 'outside');
    await rm(f.mediaPath); await symlink(elsewhere, f.mediaPath);
    const destination = path.join(f.outputParent, 'symlink');
    await assert.rejects(createBackup(options(f, destination)), { code: 'UNSAFE_MEDIA_ENTRY' });
    assert.equal(await lstat(destination).then(() => true, () => false), false);
  });
});
