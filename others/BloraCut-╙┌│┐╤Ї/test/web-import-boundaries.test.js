import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { moduleSpecifiers, resolveRelativeImport, sourceFiles, sourceRoot } from './architecture/source-scanner.js';

test('browser feature domains do not import panel implementations or composition roots', async () => {
  const webRoot = path.join(sourceRoot, 'web');
  const featureNames = new Set((await readdir(path.join(webRoot, 'features'))).filter((name) => name.endsWith('.js')));
  const domains = await readdir(webRoot, { withFileTypes: true });
  for (const entry of domains.filter((candidate) => candidate.isDirectory() && !['features', 'lib', 'panels', 'styles'].includes(candidate.name))) {
    const domain = entry.name;
    for (const file of await sourceFiles(path.join(webRoot, domain))) {
      const specifiers = moduleSpecifiers(await readFile(file, 'utf8'));
      const relativeTargets = await Promise.all(specifiers.filter((specifier) => specifier.startsWith('.'))
        .map((specifier) => resolveRelativeImport(file, specifier)));
      const targets = [...specifiers.filter((specifier) => !specifier.startsWith('.')), ...relativeTargets.filter(Boolean)];
      assert.equal(targets.some((target) => /(?:^|\/)app\.js$/.test(target)), false, `${path.relative(sourceRoot, file)} imports the app root`);
      assert.equal(targets.some((target) => target.includes('/features/')), false, `${path.relative(sourceRoot, file)} imports a panel implementation`);
      assert.equal(targets.some((target) => featureNames.has(path.posix.basename(target))), false, `${path.relative(sourceRoot, file)} imports a feature panel`);
    }
  }
});

test('browser domain modules do not import root controllers or sibling domains', async () => {
  const webRoot = path.join(sourceRoot, 'web');
  const domains = (await readdir(webRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && !['features', 'lib', 'panels', 'styles'].includes(entry.name))
    .map(({ name }) => name);
  const roots = new Set((await readdir(webRoot)).filter((name) => name.endsWith('.js')));
  for (const domain of domains) {
    for (const file of await sourceFiles(path.join(webRoot, domain))) {
      const specifiers = moduleSpecifiers(await readFile(file, 'utf8'));
      for (const specifier of specifiers) {
        if (!specifier.startsWith('.')) continue;
        const target = await resolveRelativeImport(file, specifier);
        if (!target) continue;
        const resolved = path.relative(webRoot, target).split(path.sep).join('/');
        assert.equal(roots.has(resolved), false, `${path.relative(sourceRoot, file)} imports root controller ${resolved}`);
        assert.equal(domains.some((other) => other !== domain && (resolved === other || resolved.startsWith(`${other}/`))), false, `${path.relative(sourceRoot, file)} imports sibling domain ${resolved}`);
      }
    }
  }
});
