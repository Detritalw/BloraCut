import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withApp } from './helpers/app.js';

const webRoot = fileURLToPath(new URL('../src/web/', import.meta.url));

async function browserAssets(directory = webRoot, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  const assets = [];
  for (const entry of entries) {
    if (entry.isDirectory()) assets.push(...await browserAssets(path.join(directory, entry.name), `${prefix}${entry.name}/`));
    else if (entry.name.endsWith('.js') || entry.name.endsWith('.css') || (prefix.startsWith('panels/') && entry.name.endsWith('.html'))) {
      const pathname = `/${prefix}${entry.name}`;
      assets.push([pathname, entry.name.endsWith('.css') ? 'text/css' : entry.name.endsWith('.html') ? 'text/html' : 'text/javascript']);
    }
  }
  return assets;
}

test('server serves split browser resources and blocks unknown or traversing assets', async () => {
  await withApp(async (base) => {
    const index = await fetch(`${base}/`);
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type'), /text\/html/);
    const document = await index.text();
    for (const panel of ['assetsTitle', 'previewTitle', 'agentTitle', 'timelineTitle', 'exportTitle']) assert.match(document, new RegExp(`id="${panel}"`));
    assert.doesNotMatch(document, /\{\{[A-Z_]+\}\}/);
    for (const [asset, type] of await browserAssets()) {
      const response = await fetch(`${base}${asset}`);
      assert.equal(response.status, 200, asset);
      assert.match(response.headers.get('content-type'), new RegExp(type), asset);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff', asset);
    }
    for (const asset of ['/lib/%2e%2e/%2e%2e/core/projects.js', '/lib/secret.js']) assert.equal((await fetch(`${base}${asset}`)).status, 404, asset);
  });
});
