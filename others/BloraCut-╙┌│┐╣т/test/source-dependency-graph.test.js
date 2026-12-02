import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { relativeImports, resolveRelativeImport, sourceFiles, sourceRoot } from './architecture/source-scanner.js';

test('source modules do not form circular relative dependencies', async () => {
  const files = await sourceFiles(sourceRoot);
  const knownFiles = new Set(files.map((file) => path.resolve(file)));
  const dependencies = new Map();
  for (const file of files) {
    const imports = relativeImports(await readFile(file, 'utf8'));
    const targets = (await Promise.all(imports.map((specifier) => resolveRelativeImport(file, specifier)))).filter((target) => knownFiles.has(target));
    dependencies.set(path.resolve(file), targets);
  }
  const visited = new Set();
  const active = new Set();
  const stack = [];
  function visit(file) {
    if (active.has(file)) {
      const cycle = [...stack.slice(stack.indexOf(file)), file].map((item) => path.relative(sourceRoot, item));
      assert.fail(`circular source dependency: ${cycle.join(' -> ')}`);
    }
    if (visited.has(file)) return;
    active.add(file);
    stack.push(file);
    for (const target of dependencies.get(file) ?? []) visit(target);
    stack.pop();
    active.delete(file);
    visited.add(file);
  }
  for (const file of dependencies.keys()) visit(file);
});
