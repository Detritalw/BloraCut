import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { moduleSpecifiers, sourceRoot } from './architecture/source-scanner.js';

test('render result route delegates filesystem ownership to the renderer', async () => {
  const route = await readFile(path.join(sourceRoot, 'api/routes/render-results.js'), 'utf8');
  assert.match(route, /renderer\.openResult/);
  assert.doesNotMatch(route, /node:(?:fs|fs\/promises)|from ['"]node:path|\boutputRoot\b|process\.env/);
});

test('API app composes router and request handler without owning either implementation', async () => {
  const app = await readFile(path.join(sourceRoot, 'api/app.js'), 'utf8');
  const imports = moduleSpecifiers(app);
  assert.equal(imports.some((specifier) => /api\/routes\//.test(specifier)), false);
  assert.equal(imports.some((specifier) => specifier.endsWith('/router.js')), true);
  assert.equal(imports.some((specifier) => specifier.endsWith('/request-handler.js')), true);
  assert.doesNotMatch(app, /url\.pathname|request\.method|writeHead\s*\(/);
});

test('API server lifecycle delegates active job cleanup to the runner', async () => {
  const app = await readFile(path.join(sourceRoot, 'api/app.js'), 'utf8');
  assert.match(app, /server\.once\('close',\s*\(\)\s*=>\s*jobRunner\.close\(\)\)/);
  assert.doesNotMatch(app, /for\s*\([^)]*job|controller\.abort\(|renderer\.cancel\(/);
});
