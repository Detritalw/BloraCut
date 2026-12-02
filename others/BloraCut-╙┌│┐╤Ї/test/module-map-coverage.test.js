import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { listSourceFiles, matchesSourcePattern, sourceRoot } from './architecture/module-map-scanner.js';
import { assertDisjointOwnerScopes, assertUniqueOwners, fixtureConsumers, listJavaScriptFiles, matchesModulePattern, ownerDeclarations, root, testRoot } from './architecture/module-map-scanner.js';

test('test suites and fixtures have exactly one owner', async () => {
  const map = await readFile(path.join(root, 'docs/module-map.md'), 'utf8');
  const declarations = ownerDeclarations(map.split('## 并行开发规则')[0], ['test/']).map(({ ownerIndex, paths }) => ({ ownerIndex, paths: paths.filter((candidate) => candidate.endsWith('.js')) }));
  const files = (await listJavaScriptFiles(testRoot)).map((file) => path.relative(root, file).split(path.sep).join('/'));
  assertUniqueOwners(assert, files, declarations, (pattern, file) => pattern === file || matchesModulePattern(pattern, file));
  assertDisjointOwnerScopes(assert, files, declarations, (pattern, file) => pattern === file || matchesModulePattern(pattern, file));
});

test('shared test fixtures declare every importing suite', async () => {
  const map = await readFile(path.join(root, 'docs/module-map.md'), 'utf8');
  const testFiles = await listJavaScriptFiles(testRoot);
  const fixtures = testFiles.filter((file) => file.split(path.sep).includes('helpers')).map((file) => path.relative(root, file).split(path.sep).join('/'));
  const consumers = await fixtureConsumers(testFiles);
  const lines = map.split('\n').filter((candidate) => candidate.startsWith('| '));
  for (const fixture of fixtures) {
    const ownerLines = lines.filter((candidate) => candidate.split('`').filter((_, index) => index % 2 === 1).some((pattern) => pattern.startsWith('test/') && matchesModulePattern(pattern, fixture)));
    assert.ok(ownerLines.length, `fixture owner declaration missing ${fixture}`);
    for (const consumer of consumers.get(fixture) ?? []) {
      const consumerOwned = lines.some((line) => line.split('`').filter((_, index) => index % 2 === 1).some((pattern) => pattern.startsWith('test/') && matchesModulePattern(pattern, consumer)));
      assert.ok(consumerOwned, `${fixture} consumer has no owner declaration: ${consumer}`);
    }
  }
});

test('module map pattern syntax handles braces and exact files', () => {
  assert.equal(matchesModulePattern('test/{foo,bar}.test.js', 'test/foo.test.js'), true);
  assert.equal(matchesModulePattern('test/{foo,bar}.test.js', 'test/baz.test.js'), false);
  assert.equal(matchesModulePattern('test/exact.test.js', 'test/exact.test.js'), true);
});

test('owner scope overlap reports every path assigned across owners', () => {
  const failures = [];
  const fakeAssert = { deepEqual(actual, expected, message) { if (JSON.stringify(actual) !== JSON.stringify(expected)) failures.push(message); } };
  const declarations = [{ ownerIndex: 0, paths: ['src/web/**'] }, { ownerIndex: 1, paths: ['src/web/app.js'] }];
  const matches = (pattern, file) => pattern === 'src/web/**' ? file.startsWith('src/web/') : pattern === file;
  assertDisjointOwnerScopes(fakeAssert, ['src/web/app.js', 'src/web/features/preview.js'], declarations, matches);
  assert.equal(failures.length, 1);
});
