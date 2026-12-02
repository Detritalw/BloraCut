import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { assertDisjointOwnerScopes, assertUniqueOwners, listCollaborationFiles, listJavaScriptFiles, listSourceFiles, matchesSourcePattern, ownerDeclarations, root, sourceRoot, scriptRoot, githubRoot } from './architecture/module-map-scanner.js';

test('source modules and browser assets have exactly one owner', async () => {
  const map = await readFile(path.join(root, 'docs/module-map.md'), 'utf8');
  const declarations = ownerDeclarations(map.split('## 并行开发规则')[0], ['src/', 'scripts/', '.github/']);
  const paths = [...await listSourceFiles(sourceRoot), ...await listJavaScriptFiles(scriptRoot), ...await listCollaborationFiles(githubRoot)];
  const files = paths.map((file) => path.relative(root, file).split(path.sep).join('/'));
  assertUniqueOwners(assert, files, declarations, matchesSourcePattern);
  assertDisjointOwnerScopes(assert, files, declarations, matchesSourcePattern);
});

test('source ownership globs respect directory boundaries', () => {
  assert.equal(matchesSourcePattern('src/web/preview/**', 'src/web/preview/clip-player.js'), true);
  assert.equal(matchesSourcePattern('src/web/preview/**', 'src/web/preview.js'), false);
  assert.equal(matchesSourcePattern('src/web/preview/**', 'src/web/preview-extra/file.js'), false);
  assert.equal(matchesSourcePattern('src/web/styles/*', 'src/web/styles/timeline.css'), true);
  assert.equal(matchesSourcePattern('src/web/styles/*', 'src/web/styles/nested/timeline.css'), false);
});
