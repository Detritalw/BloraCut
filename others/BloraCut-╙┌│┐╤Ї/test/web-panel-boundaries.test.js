import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { moduleSpecifiers, sourceFiles, sourceRoot } from './architecture/source-scanner.js';
import { webFeatureSiblingImports } from './architecture/web-feature-imports.js';

test('web feature panels do not import sibling panels or own persistent project state', async () => {
  const features = path.join(sourceRoot, 'web/features');
  const files = await sourceFiles(features);
  const panelNames = new Set((await readdir(features)).filter((name) => name.endsWith('.js')));
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const specifiers = moduleSpecifiers(source);
    const imports = webFeatureSiblingImports(specifiers, file, features, panelNames);
    for (const imported of imports) assert.equal(panelNames.has(imported), false, `${path.relative(sourceRoot, file)} imports sibling panel ${imported}`);
    assert.equal(specifiers.some((specifier) => /(?:^|\/)app\.js$/.test(specifier)), false, `${path.relative(sourceRoot, file)} imports a composition root`);
    assert.equal(specifiers.some((specifier) => /(?:^|\/)project-state\.js$/.test(specifier)), false, `${path.relative(sourceRoot, file)} imports the Project state owner`);
    assert.equal(/\blocalStorage\b/.test(source), false, `${path.relative(sourceRoot, file)} owns persistent browser state`);
    assert.equal(/\bcreateProjectState\s*\(/.test(source), false, `${path.relative(sourceRoot, file)} creates a Project state owner`);
    assert.equal(/\blet\s+(?:activeProject|currentProject|projectState)\b/.test(source), false, `${path.relative(sourceRoot, file)} stores a module-level Project state copy`);
    const mount = source.match(/export function mount\w*\s*\(\s*\{([^}]*)\}/);
    assert.ok(mount, `${path.relative(sourceRoot, file)} exposes an injectable mount contract`);
    if (/(?:getProject\s*\(\)|mutateProject\s*\()/.test(source)) assert.match(mount[1], /\bgetProject\b/);
    if (/\bmutateProject\s*\(/.test(source)) assert.match(mount[1], /\bmutateProject\b/);
    if (/\bsetProject\s*\(/.test(source)) assert.match(mount[1], /\bsetProject\b/);
    if (/\brequireProject\s*\(/.test(source)) assert.match(mount[1], /\brequireProject\b/);
  }
});

test('browser domain controllers use injected project state rather than importing its owner', async () => {
  const webRoot = path.join(sourceRoot, 'web');
  const allowedStateOwners = new Set([
    path.join(webRoot, 'app.js'),
    path.join(webRoot, 'lib/project-state.js'),
    path.join(webRoot, 'lib/preferences.js'),
  ]);
  for (const file of await sourceFiles(webRoot)) {
    if (allowedStateOwners.has(file)) continue;
    const relativePath = path.relative(sourceRoot, file);
    const source = await readFile(file, 'utf8');
    const specifiers = moduleSpecifiers(source);
    assert.equal(specifiers.some((specifier) => /(?:^|\/)project-state\.js$/.test(specifier)), false, `${relativePath} imports the Project state owner instead of using injected callbacks`);
    assert.equal(/\blocalStorage\b/.test(source), false, `${relativePath} owns browser persistence outside preferences`);
    assert.equal(/\bcreateProjectState\s*\(/.test(source), false, `${relativePath} creates a duplicate Project state owner`);
  }
});

test('asset list panel delegates timeline commands and project creation to their owners', async () => {
  const assetsPanel = await readFile(path.join(sourceRoot, 'web/features/assets.js'), 'utf8');
  const navigation = await readFile(path.join(sourceRoot, 'web/project-navigation.js'), 'utf8');
  assert.match(assetsPanel, /addAssetToTimeline\(/);
  assert.doesNotMatch(assetsPanel, /function addClip\(/);
  assert.doesNotMatch(assetsPanel, /function createProject\(/);
  assert.match(navigation, /function createProject\(/);
});

test('preview media event bridge belongs to the preview panel, not the composition root', async () => {
  const app = await readFile(path.join(sourceRoot, 'web/app.js'), 'utf8');
  const preview = await readFile(path.join(sourceRoot, 'web/features/preview.js'), 'utf8');
  assert.doesNotMatch(app, /timelineVideo\.addEventListener\(/);
  for (const event of ['pause', 'play', 'seeked']) assert.match(preview, new RegExp(`addEventListener\\('${event}'`));
});

test('analysis result panel delegates advisory decisions to the review controller', async () => {
  const analysis = await readFile(path.join(sourceRoot, 'web/features/analysis-review.js'), 'utf8');
  const advisory = await readFile(path.join(sourceRoot, 'web/review/advisory-controller.js'), 'utf8');
  assert.match(analysis, /createAdvisoryReviewController/);
  assert.doesNotMatch(analysis, /data-advisory-decision|\/advisories\/\$\{/);
  assert.match(advisory, /data-advisory-decision/);
  assert.match(advisory, /\/advisories\//);
});
