import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { relativeImports, sourceRoot } from './architecture/source-scanner.js';

const projectsRoot = path.join(sourceRoot, 'core/projects');

test('Project file persistence owns IO while schema persistence stays pure', async () => {
  const filePersistence = await readFile(path.join(projectsRoot, 'file-persistence.js'), 'utf8');
  const schemaPersistence = await readFile(path.join(projectsRoot, 'persistence.js'), 'utf8');
  const fileImports = relativeImports(filePersistence);
  const schemaImports = relativeImports(schemaPersistence);
  assert.equal(fileImports.some((specifier) => specifier.endsWith('/persistence.js')), true);
  assert.equal(schemaImports.length, 0);
  assert.match(filePersistence, /createProjectFilePersistence/);
  assert.match(filePersistence, /readFile|writeFile|rename/);
  assert.match(schemaPersistence, /migrateProjectStore/);
  assert.match(schemaPersistence, /recoverInterruptedJobs/);
  assert.doesNotMatch(schemaPersistence, /node:fs|node:path|createProjectFilePersistence/);
});
