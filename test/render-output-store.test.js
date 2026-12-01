import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRenderer } from '../src/core/renderer.js';

test('renderer output store rejects traversal filenames and opens only managed results', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'bloracut-render-open-'));
  const mediaRoot = path.join(root, 'media');
  const renderRoot = path.join(root, 'renders');
  await mkdir(mediaRoot, { recursive: true });
  await mkdir(renderRoot, { recursive: true });
  try {
    const renderer = createRenderer({ mediaRoot, outputRoot: renderRoot });
    assert.equal('outputRoot' in renderer, false);
    assert.equal(await renderer.openResult('../outside.mp4'), null);
    assert.equal(await renderer.openResult('missing.mp4'), null);
    await writeFile(path.join(renderRoot, 'result.mp4'), 'result');
    const opened = await renderer.openResult('result.mp4');
    assert.equal(opened.stats.size, 6);
    await opened.handle.close();
  } finally { await rm(root, { recursive: true, force: true }); }
});
