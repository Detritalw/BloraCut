import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { moduleSpecifiers, relativeImports, resolveRelativeImport } from './source-scanner.js';

test('source scanner includes static imports, re-exports and whitespace dynamic imports', () => {
  const source = `
    import value from './static.js';
    export { value } from './barrel.js';
    const loaded = import ( './dynamic.js' );
    const external = import('package');
  `;
  assert.deepEqual(moduleSpecifiers(source), ['./static.js', './barrel.js', './dynamic.js', 'package']);
  assert.deepEqual(relativeImports(source), ['./static.js', './barrel.js', './dynamic.js']);
});

test('route-relative resolution normalizes nested sibling paths', () => {
  const routes = path.resolve('src/api/routes');
  const file = path.join(routes, 'nested', 'handler.js');
  const specifier = '../../routes/projects.js';
  const resolved = path.relative(routes, path.resolve(path.dirname(file), specifier)).split(path.sep).join('/');
  assert.equal(resolved, 'projects.js');
});

test('relative import resolver handles explicit modules, implicit extensions and directory indexes', async () => {
  const testRoot = path.resolve('test/architecture');
  assert.equal(await resolveRelativeImport(path.join(testRoot, 'source-scanner.test.js'), './source-scanner'), path.join(testRoot, 'source-scanner.js'));
  assert.equal(await resolveRelativeImport(path.join(testRoot, 'source-scanner.test.js'), './fixtures/index'), path.join(testRoot, 'fixtures/index.js'));
  assert.equal(await resolveRelativeImport(path.join(testRoot, 'source-scanner.test.js'), './source-scanner.js'), path.join(testRoot, 'source-scanner.js'));
  assert.equal(await resolveRelativeImport(path.join(testRoot, 'source-scanner.test.js'), './missing-module'), null);
});
