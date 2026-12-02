import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sourceFiles, sourceRoot } from './architecture/source-scanner.js';

test('browser app creates exactly one project-state owner instance', async () => {
  const webRoot = path.join(sourceRoot, 'web');
  const owners = [];
  for (const file of await sourceFiles(webRoot)) if (/\bcreateProjectState\s*\(/.test(await readFile(file, 'utf8'))) owners.push(path.relative(sourceRoot, file));
  assert.deepEqual(owners.sort(), ['web/app.js', 'web/lib/project-state.js']);
  const app = await readFile(path.join(webRoot, 'app.js'), 'utf8');
  assert.equal((app.match(/createProjectState\s*\(/g) ?? []).length, 1);
});

test('DOM querying and HTML escaping remain separate shared utilities', async () => {
  const query = await readFile(path.join(sourceRoot, 'web/lib/query.js'), 'utf8');
  const html = await readFile(path.join(sourceRoot, 'web/lib/html.js'), 'utf8');
  assert.match(query, /querySelector/);
  assert.doesNotMatch(query, /replace\(/);
  assert.match(html, /replace\(/);
  assert.doesNotMatch(html, /document\.querySelector/);
});

test('browser composition wires panels and delegates timeline commands to its controller', async () => {
  const app = await readFile(path.join(sourceRoot, 'web/app.js'), 'utf8');
  const composition = await readFile(path.join(sourceRoot, 'web/composition.js'), 'utf8');
  const assetController = await readFile(path.join(sourceRoot, 'web/timeline/asset-clip-controller.js'), 'utf8');
  assert.match(app, /mountWorkbench/);
  assert.match(composition, /createAssetClipController/);
  assert.match(composition, /addAssetToTimeline:\s*assetClipController\.addAsset/);
  assert.doesNotMatch(composition, /function addAssetToTimeline|function addClip\(/);
  assert.match(assetController, /mutateProject\(/);
  assert.match(assetController, /api\(`\/api\/projects\/\$\{activeProject\.projectId\}\/operations`/);
});

test('project state is the single project-render notification boundary', async () => {
  const app = await readFile(path.join(sourceRoot, 'web/app.js'), 'utf8');
  const composition = await readFile(path.join(sourceRoot, 'web/composition.js'), 'utf8');
  const state = await readFile(path.join(sourceRoot, 'web/lib/project-state.js'), 'utf8');
  assert.match(app, /onLoaded:\s*\(\)\s*=>\s*workbench\?\.refresh\(\)/);
  assert.match(composition, /refresh\(\)\s*\{/);
  assert.match(state, /onLoaded\(project\)/);
});

test('browser preferences are independent from persistent Project state', async () => {
  const stateModule = await readFile(path.join(sourceRoot, 'web/lib/project-state.js'), 'utf8');
  const preferencesModule = await readFile(path.join(sourceRoot, 'web/lib/preferences.js'), 'utf8');
  const webFiles = await sourceFiles(path.join(sourceRoot, 'web'));
  const storageConsumers = [];
  for (const file of webFiles) if (/\blocalStorage\b/.test(await readFile(file, 'utf8'))) storageConsumers.push(path.relative(sourceRoot, file));
  assert.deepEqual(storageConsumers, ['web/lib/preferences.js']);
  assert.doesNotMatch(stateModule, /localStorage|createPreferences/);
  assert.match(preferencesModule, /localStorage/);
  assert.doesNotMatch(preferencesModule, /createProjectState|activeProject|currentProject/);
});
