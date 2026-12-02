import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const webRoot = path.join(fileURLToPath(new URL('..', import.meta.url)), 'src/web');

test('index.html is a document shell without inline application script or styles', async () => {
  const html = await readFile(path.join(webRoot, 'index.html'), 'utf8');
  assert.equal(/<script type="module">[\s\S]/.test(html), false, 'no inline module script');
  assert.equal(/<style>/.test(html), false, 'no inline style block');
  assert.match(html, /<script type="module" src="\/app\.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="\/styles\.css">/);
  assert.match(html, /<link rel="stylesheet" href="\/features\/export\.css">/);
  for (const panel of ['ASSETS', 'PREVIEW', 'AGENT', 'TIMELINE', 'EXPORT']) assert.match(html, new RegExp(`{{${panel}_PANEL}}`));
  const styles = await readFile(path.join(webRoot, 'styles.css'), 'utf8');
  for (const stylesheet of ['tokens', 'layout', 'preview', 'timeline', 'controls', 'responsive']) assert.match(styles, new RegExp(`/styles/${stylesheet}\\.css`));
});
