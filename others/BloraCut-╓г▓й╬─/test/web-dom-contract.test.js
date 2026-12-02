import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceFiles } from './architecture/source-scanner.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const webRoot = path.join(root, 'src/web');
const testRoot = path.join(root, 'test');

async function collectJavaScript(directory) {
  const files = await sourceFiles(directory);
  return files.filter((file) => file.endsWith('.js'));
}

test('browser and E2E ID selectors exist uniquely in the document shell', async () => {
  let html = await readFile(path.join(webRoot, 'index.html'), 'utf8');
  for (const panel of ['assets', 'preview', 'agent', 'timeline', 'export']) {
    const partial = await readFile(path.join(webRoot, 'panels', `${panel}.html`), 'utf8');
    html = html.replace(`{{${panel.toUpperCase()}_PANEL}}`, partial);
  }
  const ids = [...html.matchAll(/\bid="([A-Za-z][\w-]*)"/g)].map((match) => match[1]);
  const idSet = new Set(ids);
  assert.equal(idSet.size, ids.length, 'document IDs must be unique');

  const files = [...await collectJavaScript(webRoot), ...await collectJavaScript(testRoot)];
  const missing = new Map();
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const selectors = [...source.matchAll(/['"]#([A-Za-z][\w-]*)['"]/g)].map((match) => match[1]);
    for (const id of selectors) {
      if (idSet.has(id)) continue;
      const references = missing.get(id) ?? [];
      references.push(path.relative(root, file));
      missing.set(id, references);
    }
  }
  assert.deepEqual([...missing].map(([id, filesForId]) => `${id}: ${filesForId.join(', ')}`), []);
});
