import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { relativeImports, sourceRoot } from './architecture/source-scanner.js';

const projectsRoot = path.join(sourceRoot, 'core/projects');

test('Project file persistence owns IO while schema persistence stays pure', async () => {
  const filePersistence = await readFile(path.join(projectsRoot, 'file-persistence.js'), 'utf8');
  const schemaPersistence = await readFile(path.join(projectsRoot, 'persistence.js'), 'utf8');
  const timelineValidation = await readFile(path.join(projectsRoot, 'timeline-validation.js'), 'utf8');
  const eventSequence = await readFile(path.join(projectsRoot, 'event-sequence.js'), 'utf8');
  const fileImports = relativeImports(filePersistence);
  const schemaImports = relativeImports(schemaPersistence);
  const timelineImports = relativeImports(timelineValidation);
  assert.equal(fileImports.some((specifier) => specifier.endsWith('/persistence.js')), true);
  assert.equal(schemaImports.length, 3);
  assert.deepEqual(schemaImports.map((specifier) => path.basename(specifier)).sort(), ['event-sequence.js', 'timeline-validation.js', 'types.js']);
  assert.equal(timelineImports.every((specifier) => specifier.startsWith('../speed-color/')), true);
  assert.match(filePersistence, /createProjectFilePersistence/);
  assert.match(filePersistence, /readFile|writeFile|rename/);
  assert.match(schemaPersistence, /migrateProjectStore/);
  assert.match(schemaPersistence, /recoverInterruptedJobs/);
  assert.match(timelineValidation, /validateTimeline/);
  assert.match(eventSequence, /canAdvanceEventSequence/);
  assert.doesNotMatch(eventSequence, /node:fs|node:path|projects\/(persistence|job-record)\.js/);
  assert.doesNotMatch(schemaPersistence, /node:fs|node:path|createProjectFilePersistence/);
  assert.doesNotMatch(timelineValidation, /node:fs|node:path|createProjectFilePersistence/);
});
