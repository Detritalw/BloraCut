import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { moduleSpecifiers, resolveRelativeImport, sourceFiles, sourceRoot } from './architecture/source-scanner.js';

const routeImportAllowlist = {
  'advisories.js': ['../http.js'],
  'assets.js': ['../http.js'],
  'jobs.js': ['../http.js'],
  'media.js': ['../http.js'],
  'projects.js': ['../http.js'],
  'proposals.js': ['../http.js'],
  'render-results.js': ['../http.js'],
  'prototypes.js': [
    '../../core/group-prototypes/speed.js', '../../core/group-prototypes/color.js', '../../core/group-prototypes/music.js',
    '../../core/group-prototypes/keyframes.js', '../../core/group-prototypes/effect-registry.js',
    '../../core/group-prototypes/effects.js', '../../core/group-prototypes/effect-panel.js',
  ],
  'timeline.js': ['../contracts/timeline-validation.js', '../http.js'],
  'web-assets.js': ['node:fs/promises', 'node:url', 'node:path', '../web-assets/catalog.js', '../web-assets/document.js'],
};

test('API route groups depend only on explicitly allowed route adapters', async () => {
  const routes = path.join(sourceRoot, 'api/routes');
  const routeFiles = await sourceFiles(routes);
  for (const file of routeFiles) {
    const specifiers = moduleSpecifiers(await readFile(file, 'utf8'));
    const name = path.basename(file);
    const allowedImports = routeImportAllowlist[name] ?? [];
    assert.deepEqual(specifiers.filter((specifier) => !allowedImports.includes(specifier)), [], `${path.relative(sourceRoot, file)} has imports outside its explicit allowlist`);
    const resolvedImports = (await Promise.all(specifiers.filter((specifier) => specifier.startsWith('.')).map((specifier) => resolveRelativeImport(file, specifier)))).filter(Boolean);
    const siblingRoutes = resolvedImports.map((imported) => path.relative(routes, imported).split(path.sep).join('/')).filter((imported) => routeFiles.some((candidate) => path.relative(routes, candidate).replaceAll(path.sep, '/') === imported));
    assert.deepEqual(new Set(siblingRoutes), new Set(), `${path.relative(sourceRoot, file)} has undeclared route dependencies`);
  }
});

test('prototype route dispatches concrete algorithm families instead of a compatibility barrel', async () => {
  const imports = moduleSpecifiers(await readFile(path.join(sourceRoot, 'api/routes/prototypes.js'), 'utf8'));
  assert.equal(imports.some((specifier) => /core\/group-prototypes\.js$/.test(specifier)), false);
  for (const family of ['speed', 'color', 'music', 'keyframes', 'effect-registry', 'effects', 'effect-panel']) assert.equal(imports.some((specifier) => specifier.endsWith(`/group-prototypes/${family}.js`)), true);
});

test('API route groups do not import application workflows or core service facades', async () => {
  const routes = path.join(sourceRoot, 'api/routes');
  for (const file of await sourceFiles(routes)) {
    const specifiers = moduleSpecifiers(await readFile(file, 'utf8'));
    assert.equal(specifiers.some((specifier) => /(?:^|\/)application\//.test(specifier)), false, `${path.relative(sourceRoot, file)} imports an application workflow`);
    assert.equal(specifiers.some((specifier) => /core\/(?:projects|media|analyzer|renderer|backup|group-prototypes)\.js$/.test(specifier)), false, `${path.relative(sourceRoot, file)} imports a core compatibility facade`);
  }
});

test('domain API route groups do not own filesystem or path access', async () => {
  const routes = path.join(sourceRoot, 'api/routes');
  for (const file of await sourceFiles(routes)) {
    if (path.basename(file) === 'web-assets.js') continue;
    const specifiers = moduleSpecifiers(await readFile(file, 'utf8'));
    assert.equal(specifiers.some((specifier) => /^node:(?:fs|fs\/promises|path|url)$/.test(specifier)), false, `${path.relative(sourceRoot, file)} imports a filesystem/path module`);
  }
});
