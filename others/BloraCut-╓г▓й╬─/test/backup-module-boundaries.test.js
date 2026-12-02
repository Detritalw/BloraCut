import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { relativeImports, sourceFiles, sourceRoot } from './architecture/source-scanner.js';

test('backup use cases share contracts without importing one another', async () => {
  const backupRoot = path.join(sourceRoot, 'core/backup');
  const files = await sourceFiles(backupRoot);
  const concreteFiles = new Set(files.map((file) => path.basename(file)));
  const useCases = new Set(['create.js', 'preview.js', 'verify.js']);
  for (const file of files) {
    if (!useCases.has(path.basename(file))) continue;
    const imports = relativeImports(await readFile(file, 'utf8')).map((specifier) => path.resolve(path.dirname(file), specifier));
    for (const target of imports) {
      if (!concreteFiles.has(path.basename(target))) continue;
      assert.equal(useCases.has(path.basename(target)), false, `${path.relative(sourceRoot, file)} imports sibling use case ${path.basename(target)}`);
    }
  }
});

test('backup compatibility facade exposes the supported use cases and shared contract', async () => {
  const facade = await import('../src/core/backup.js');
  assert.deepEqual(Object.keys(facade).sort(), ['BackupError', 'BACKUP_FORMAT_VERSION', 'DEFAULT_BACKUP_LIMITS', 'createBackup', 'previewBackup', 'verifyBackup'].sort());
});
