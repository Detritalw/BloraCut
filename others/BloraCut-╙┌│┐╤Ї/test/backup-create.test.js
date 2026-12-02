import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, rm, symlink, lstat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createBackup } from '../src/core/backup.js';
import { backupOptions, withBackupFixture } from './helpers/backup.js';

test('creates a hashed bundle of project JSON and referenced media while excluding renders', async () => {
  await withBackupFixture(async (fixture) => {
    const destination = path.join(fixture.outputParent, 'snapshot');
    const created = await createBackup(backupOptions(fixture, destination));
    assert.equal(created.fileCount, 2);
    assert.equal(created.manifest.diagnostics.metadataOnlyAssetCount, 1);
    assert.equal(created.manifest.diagnostics.orphanMediaCount, 0);
    assert.equal(created.manifest.excluded.includes('render outputs'), true);
    assert.deepEqual((await readdir(destination)).sort(), ['manifest.json', 'media', 'project-store.json']);
    assert.deepEqual(await readdir(path.join(destination, 'media')), [fixture.storageName]);
    assert.deepEqual(await readFile(fixture.mediaPath), fixture.mediaBytes);
    assert.equal((await readdir(fixture.renderRoot)).includes('render-result.mp4'), true);
  });
});

test('refuses existing, nested, symlink and oversized destinations without modifying source', async () => {
  await withBackupFixture(async (fixture) => {
    const existing = path.join(fixture.outputParent, 'exists');
    await mkdir(existing);
    await assert.rejects(createBackup(backupOptions(fixture, existing)), { code: 'DESTINATION_EXISTS' });
    await assert.rejects(createBackup(backupOptions(fixture, path.join(fixture.mediaRoot, 'backup'))), { code: 'DESTINATION_INSIDE_SOURCE' });
    await assert.rejects(createBackup(backupOptions(fixture, path.join(fixture.renderRoot, 'backup'))), { code: 'DESTINATION_INSIDE_SOURCE' });
    const link = path.join(fixture.outputParent, 'link');
    await symlink(existing, link);
    await assert.rejects(createBackup(backupOptions(fixture, link)), { code: 'DESTINATION_EXISTS' });
    await assert.rejects(createBackup({ ...backupOptions(fixture, path.join(fixture.outputParent, 'too-large')), limits: { maxTotalBytes: 10 } }), { code: 'BACKUP_SIZE_LIMIT' });
    assert.deepEqual(await readFile(fixture.mediaPath), fixture.mediaBytes);
  });
});

test('fails missing referenced media and cleans only its staging directory', async () => {
  await withBackupFixture(async (fixture) => {
    await rm(fixture.mediaPath);
    const destination = path.join(fixture.outputParent, 'missing');
    await assert.rejects(createBackup(backupOptions(fixture, destination)), { code: 'SOURCE_MISSING' });
    assert.equal(await lstat(destination).then(() => true, () => false), false);
    assert.equal((await readdir(fixture.outputParent)).length, 0);
  });
});

test('detects source mutation during snapshot and removes partial bundle', async () => {
  await withBackupFixture(async (fixture) => {
    const destination = path.join(fixture.outputParent, 'racy');
    await assert.rejects(createBackup({ ...backupOptions(fixture, destination), onCopy: async () => writeFile(fixture.mediaPath, 'changed-after-inventory') }), { code: 'SOURCE_CHANGED' });
    assert.equal(await lstat(destination).then(() => true, () => false), false);
    assert.equal((await readdir(fixture.outputParent)).length, 0);
  });
});

test('cleans the staging directory when a backup output stream fails to open', async () => {
  await withBackupFixture(async (fixture) => {
    const destination = path.join(fixture.outputParent, 'write-failure');
    await assert.rejects(createBackup({
      ...backupOptions(fixture, destination),
      onCopy: () => rm(path.join(destination, 'media'), { recursive: true, force: true }),
    }));
    assert.equal(await lstat(destination).then(() => true, () => false), false);
    assert.deepEqual(await readdir(fixture.outputParent), []);
  });
});

test('does not remove a destination replaced while backup is staging', async () => {
  await withBackupFixture(async (fixture) => {
    const destination = path.join(fixture.outputParent, 'replaced');
    const outside = path.join(fixture.root, 'outside');
    await mkdir(outside);
    await assert.rejects(createBackup({
      ...backupOptions(fixture, destination),
      onCopy: async () => {
        await rm(destination, { recursive: true });
        await symlink(outside, destination);
        throw new Error('stop backup');
      },
    }), /stop backup/);
    assert.equal((await lstat(destination)).isSymbolicLink(), true);
    assert.deepEqual(await readdir(outside), []);
  });
});

test('rejects symlinked referenced media before creating a bundle', async () => {
  await withBackupFixture(async (fixture) => {
    const elsewhere = path.join(fixture.root, 'outside.mp4');
    await writeFile(elsewhere, 'outside');
    await rm(fixture.mediaPath);
    await symlink(elsewhere, fixture.mediaPath);
    const destination = path.join(fixture.outputParent, 'symlink');
    await assert.rejects(createBackup(backupOptions(fixture, destination)), { code: 'UNSAFE_MEDIA_ENTRY' });
    assert.equal(await lstat(destination).then(() => true, () => false), false);
  });
});

test('refuses stores that violate the Project persistence schema', async () => {
  await withBackupFixture(async (fixture) => {
    const store = JSON.parse(await readFile(fixture.dataFile, 'utf8'));
    store.projects[0].timeline.tracks = [{ trackId: 'trk_duplicate', kind: 'other', clips: [] }];
    await writeFile(fixture.dataFile, JSON.stringify(store));
    const destination = path.join(fixture.outputParent, 'invalid-store');

    await assert.rejects(createBackup(backupOptions(fixture, destination)), { code: 'INVALID_STORE' });
    assert.equal(await lstat(destination).then(() => true, () => false), false);
    assert.deepEqual(await readdir(fixture.outputParent), []);
  });
});
