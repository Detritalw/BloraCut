import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleSpecifiers } from './architecture/source-scanner.js';
import { resolveWebAsset } from '../src/api/web-assets/catalog.js';

const root = fileURLToPath(new URL('../src/web/', import.meta.url));
const webRootUrl = new URL('../src/web/', import.meta.url);

async function collectWebFiles(directory = root) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectWebFiles(file));
    else if (entry.name.endsWith('.js') || entry.name.endsWith('.css') || entry.name.endsWith('.html')) files.push(file);
  }
  return files;
}

function resolveReference(importer, reference) {
  if (reference.startsWith('/')) return reference;
  return `/${path.posix.normalize(path.posix.join(path.posix.dirname(importer), reference))}`;
}

test('browser asset references resolve to existing catalogued resources', async () => {
  const files = await collectWebFiles();
  const references = [];
  for (const file of files) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    const source = await readFile(file, 'utf8');
    if (file.endsWith('.js')) {
      references.push(...moduleSpecifiers(source).filter((specifier) => specifier.startsWith('.') || specifier.startsWith('/'))
        .map((specifier) => [relative, resolveReference(relative, specifier)]));
    }
    if (file.endsWith('.css')) {
      const imports = [...source.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]\)?/g)].map((match) => match[1]);
      references.push(...imports.map((specifier) => [relative, resolveReference(relative, specifier)]));
    }
    if (file.endsWith('.html')) {
      const assets = [...source.matchAll(/(?:href|src)="(\/(?!\/)[^"#]+)"/g)].map((match) => match[1]);
      references.push(...assets.filter((asset) => !asset.startsWith('/api/')).map((asset) => [relative, asset]));
    }
  }

  for (const [importer, pathname] of references) {
    const asset = resolveWebAsset(pathname, webRootUrl);
    assert.ok(asset, `${importer} references non-catalogued browser asset ${pathname}`);
    await assert.doesNotReject(access(fileURLToPath(asset.assetUrl)), `${importer} references missing browser asset ${pathname}`);
  }
});

test('document shell composes every panel partial exactly once', async () => {
  const shell = await readFile(path.join(root, 'index.html'), 'utf8');
  const panelFiles = (await readdir(path.join(root, 'panels'))).filter((file) => file.endsWith('.html')).sort();
  const placeholders = [...shell.matchAll(/\{\{([A-Z_]+)_PANEL\}\}/g)].map((match) => `${match[1].toLowerCase()}.html`).sort();
  assert.deepEqual(placeholders, panelFiles);
  const documentAssembly = await readFile(new URL('../src/api/web-assets/document.js', import.meta.url), 'utf8');
  for (const name of panelFiles.map((file) => path.basename(file, '.html'))) assert.match(documentAssembly, new RegExp(`'${name}'`));
});
