import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { moduleSpecifiers, sourceRoot } from './architecture/source-scanner.js';

test('job runner consumes registered workers without coupling to worker implementations', async () => {
  const runner = path.join(sourceRoot, 'application/job-runner.js');
  const specifiers = moduleSpecifiers(await readFile(runner, 'utf8'));
  assert.equal(specifiers.some((specifier) => /job-workers\/(?:analyze|render|registry)\.js$/.test(specifier)), false);
  assert.match(await readFile(runner, 'utf8'), /workerRegistry\[job\.kind\]/);
});
