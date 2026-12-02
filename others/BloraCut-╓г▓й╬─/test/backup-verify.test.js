import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createBackup, verifyBackup, previewBackup } from '../src/core/backup.js';
import { backupOptions, withBackupFixture } from './helpers/backup.js';

test('verification and preview inspect a bundle without modifying source or bundle', async () => {
  await withBackupFixture(async (fixture) => {
    const destination = path.join(fixture.outputParent, 'snapshot');
    await createBackup(backupOptions(fixture, destination));
    const beforeManifest = await readFile(path.join(destination, 'manifest.json'));
    const verified = await verifyBackup({ bundlePath: destination });
    assert.equal(verified.ok, true, JSON.stringify(verified.issues));
    const preview = await previewBackup({ bundlePath: destination });
    assert.equal(preview.preview.projects[0].projectId, 'prj_one');
    assert.deepEqual(await readFile(path.join(destination, 'manifest.json')), beforeManifest);
    assert.deepEqual(await readFile(fixture.mediaPath), fixture.mediaBytes);
  });
});

test('verification detects tampered payload and unsafe manifest paths read-only', async () => {
  await withBackupFixture(async (fixture) => {
    const destination = path.join(fixture.outputParent, 'tamper');
    await createBackup(backupOptions(fixture, destination));
    const target = path.join(destination, 'media', fixture.storageName);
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
    assert.equal((await readdir(fixture.mediaRoot)).includes(fixture.storageName), true);
  });
});

test('legacy stores without assets can be created, verified and previewed', async () => {
  await withBackupFixture(async (fixture) => {
    const legacyStore = {
      schemaVersion: 0,
      projects: [{ projectId: 'prj_legacy', name: 'Legacy', revision: 0, timeline: { tracks: [] } }],
    };
    await writeFile(fixture.dataFile, JSON.stringify(legacyStore));
    await writeFile(fixture.mediaPath, '');
    const destination = path.join(fixture.outputParent, 'legacy');

    const created = await createBackup(backupOptions(fixture, destination));
    assert.equal(created.manifest.sourceSchemaVersion, 0);
    assert.equal(created.fileCount, 1);
    assert.deepEqual(await readdir(path.join(destination, 'media')), []);
    assert.equal((await verifyBackup({ bundlePath: destination })).ok, true);

    const preview = await previewBackup({ bundlePath: destination });
    assert.equal(preview.preview.schemaVersion, 1);
    assert.deepEqual(preview.preview.projects, [{
      projectId: 'prj_legacy',
      name: 'Legacy',
      revision: 0,
      assetCount: 0,
    }]);
    assert.deepEqual(preview.preview.assets, []);
  });
});
