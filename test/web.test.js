import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/api/app.js';
import { createProjectStore } from '../src/core/projects.js';
import { mkdtemp } from 'node:fs/promises';

const root = fileURLToPath(new URL('..', import.meta.url));
const webRoot = path.join(root, 'src/web');

async function listWebModules(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listWebModules(full));
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

test('all browser modules parse as JavaScript', async () => {
  const modules = await listWebModules(webRoot);
  assert.ok(modules.length >= 8, `expected split web modules, found ${modules.length}`);
  for (const module of modules) {
    const checked = spawnSync(process.execPath, ['--check', module], { encoding: 'utf8' });
    assert.equal(checked.status, 0, `${module}: ${checked.stderr || checked.stdout}`);
  }
});

test('index.html is a document shell without inline application script or styles', async () => {
  const html = await readFile(path.join(webRoot, 'index.html'), 'utf8');
  assert.equal(/<script type="module">[\s\S]/.test(html), false, 'no inline module script');
  assert.equal(/<style>/.test(html), false, 'no inline style block');
  assert.match(html, /<script type="module" src="\/app\.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="\/styles\.css">/);
});

test('web feature modules do not import each other or hold their own project store', async () => {
  const features = await listWebModules(path.join(webRoot, 'features'));
  for (const file of features) {
    const source = await readFile(file, 'utf8');
    assert.equal(/from '\.\.\/\.\.\//.test(source), false, `${file} must not reach outside web/`);
    assert.equal(/from '\.\/(assets|timeline|preview|analysis-review|layout)\.js'/.test(source), false, `${file} must not import sibling features`);
    assert.equal(/localStorage/.test(source) && !file.endsWith('layout.js'), false, `${file} must use injected preferences`);
  }
});

test('server serves the split web assets with correct content types and blocks traversal', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bloracut-web-'));
  const projects = createProjectStore({ filePath: path.join(directory, 'data.json') });
  await projects.ready();
  const app = createApp({ projects });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    const index = await fetch(`${base}/`);
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type'), /text\/html/);
    for (const [asset, type] of [['/app.js', 'text/javascript'], ['/styles.css', 'text/css'], ['/preview-controller.js', 'text/javascript'], ['/lib/dom.js', 'text/javascript'], ['/lib/api.js', 'text/javascript'], ['/lib/project-state.js', 'text/javascript'], ['/features/assets.js', 'text/javascript'], ['/features/timeline.js', 'text/javascript'], ['/features/preview.js', 'text/javascript'], ['/features/analysis-review.js', 'text/javascript'], ['/features/export.js', 'text/javascript'], ['/features/layout.js', 'text/javascript']]) {
      const response = await fetch(`${base}${asset}`);
      assert.equal(response.status, 200, asset);
      assert.match(response.headers.get('content-type'), new RegExp(type), asset);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff', asset);
    }
    const traversal = await fetch(`${base}/lib/%2e%2e/%2e%2e/core/projects.js`);
    assert.equal(traversal.status, 404);
    const unknown = await fetch(`${base}/lib/secret.js`);
    assert.equal(unknown.status, 404);
  } finally {
    await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
    await rm(directory, { recursive: true, force: true });
  }
});
