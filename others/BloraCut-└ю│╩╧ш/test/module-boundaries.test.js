import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { moduleSpecifiers, relativeImports, resolveRelativeImport, sourceFiles, sourceRoot } from './architecture/source-scanner.js';

test('core modules do not depend on API or browser layers', async () => {
  for (const file of await sourceFiles(path.join(sourceRoot, 'core'))) {
    const source = await readFile(file, 'utf8');
    assert.equal(moduleSpecifiers(source).some((specifier) => /(?:^|\/)api\/|(?:^|\/)web\//.test(specifier)), false, `${path.relative(sourceRoot, file)} crosses into API or Web layers`);
  }
});
test('core implementation modules do not depend back on compatibility facades', async () => {
  const facadePaths = new Set(['projects.js', 'media.js', 'analyzer.js', 'renderer.js', 'backup.js', 'group-prototypes.js']);
  for (const directory of ['projects', 'media', 'analyzer', 'renderer', 'backup', 'group-prototypes']) {
    for (const file of await sourceFiles(path.join(sourceRoot, 'core', directory))) {
      const source = await readFile(file, 'utf8');
      const imports = (await Promise.all(relativeImports(source).map((specifier) => resolveRelativeImport(file, specifier)))).filter(Boolean);
      for (const target of imports) {
        if (path.dirname(target) === path.resolve(sourceRoot, 'core')) assert.equal(facadePaths.has(path.basename(target)), false, `${path.relative(sourceRoot, file)} imports compatibility facade ${path.basename(target)}`);
      }
    }
  }
});
test('compatibility facades are consumed only by composition roots and explicit adapters', async () => {
  const facadeConsumers = new Map([
    ['core/projects.js', new Set(['api/app.js'])],
    ['core/media.js', new Set(['api/app.js', 'server.js'])],
    ['core/analyzer.js', new Set(['api/app.js', 'server.js'])],
    ['core/renderer.js', new Set(['api/app.js'])],
    ['core/backup.js', new Set(['cli/backup.js'])],
    ['core/group-prototypes.js', new Set()],
  ]);
  const facadePaths = new Map([...facadeConsumers.keys()].map((file) => [path.resolve(sourceRoot, file), { file, consumers: facadeConsumers.get(file) }]));
  const coreRoot = path.join(sourceRoot, 'core');
  const entries = await readdir(coreRoot, { withFileTypes: true });
  const discoveredFacades = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.js') && entries.some((candidate) => candidate.isDirectory() && candidate.name === path.basename(entry.name, '.js'))).map((entry) => `core/${entry.name}`);
  assert.deepEqual(new Set(facadeConsumers.keys()), new Set(discoveredFacades), 'every directory-backed core facade must declare its allowed consumers');

  for (const file of await sourceFiles(sourceRoot)) {
    const source = await readFile(file, 'utf8');
    for (const specifier of relativeImports(source)) {
      const target = await resolveRelativeImport(file, specifier);
      const facade = target && facadePaths.get(target);
      if (!facade) continue;
      const consumer = path.relative(sourceRoot, file).split(path.sep).join('/');
      assert.equal(facade.consumers.has(consumer), true, `${consumer} imports ${facade.file}; depend on its concrete implementation module instead`);
    }
  }
});

test('application workflows do not depend on HTTP route or transport modules', async () => {
  const application = path.join(sourceRoot, 'application');
  for (const file of await sourceFiles(application)) {
    const specifiers = moduleSpecifiers(await readFile(file, 'utf8'));
    assert.equal(specifiers.some((specifier) => /(?:^|\/)api\//.test(specifier)), false, `${path.relative(sourceRoot, file)} imports HTTP implementation`);
  }
});
