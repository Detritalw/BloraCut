import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { relativeImports, sourceRoot } from './architecture/source-scanner.js';

const projectsRoot = path.join(sourceRoot, 'core/projects');

test('Project and Asset record owners remain independent and are composed by the Store', async () => {
  const projectRecord = await readFile(path.join(projectsRoot, 'project-record.js'), 'utf8');
  const assetRecord = await readFile(path.join(projectsRoot, 'asset-record.js'), 'utf8');
  assert.equal(relativeImports(projectRecord).some((specifier) => specifier.endsWith('/asset-record.js')), false);
  assert.equal(relativeImports(assetRecord).some((specifier) => specifier.endsWith('/project-record.js')), false);
  assert.match(projectRecord, /createProjectRecord/);
  assert.doesNotMatch(projectRecord, /addRegisteredAsset|addImportedAssetRecord|removeAssetRecord/);
  assert.match(assetRecord, /addRegisteredAsset/);
  assert.match(assetRecord, /removeAssetRecord/);
  assert.doesNotMatch(assetRecord, /createProjectRecord/);
  assert.doesNotMatch(assetRecord, /timeline|tracks|clips|ASSET_IN_USE/);
  assert.match(await readFile(path.join(sourceRoot, 'core/projects.js'), 'utf8'), /createProjectRecord/);
});

test('ProjectStore compatibility facade exposes only its composition API', async () => {
  const facade = await import('../src/core/projects.js');
  assert.deepEqual(Object.keys(facade), ['createProjectStore']);
});

test('asset deletion transaction composes timeline reference rules only at the Store boundary', async () => {
  const assets = await readFile(path.join(projectsRoot, 'assets.js'), 'utf8');
  const store = await readFile(path.join(sourceRoot, 'core/projects.js'), 'utf8');
  assert.doesNotMatch(assets, /isAssetReferenced|timeline\.js/);
  assert.match(assets, /removeAssetTransaction\(projectId, assetId\)/);
  assert.match(store, /removeAssetTransaction\(projectId, assetId\)\s*\{[\s\S]*?return mutate\(\(\) => \{[\s\S]*?isAssetReferenced\(project, assetId\)/);
  assert.match(store, /removeAssetRecord\(project, assetId\)/);
});
