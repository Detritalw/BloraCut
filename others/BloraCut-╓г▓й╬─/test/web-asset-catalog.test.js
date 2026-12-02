import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveWebAsset } from '../src/api/web-assets/catalog.js';

const webRoot = new URL('../src/web/', import.meta.url);

test('web asset catalog resolves only explicitly served browser modules', () => {
  assert.deepEqual(resolveWebAsset('/features/preview.js', webRoot), {
    relative: 'features/preview.js',
    assetUrl: new URL('features/preview.js', webRoot),
  });
  assert.deepEqual(resolveWebAsset('/features/proposals.js', webRoot), {
    relative: 'features/proposals.js',
    assetUrl: new URL('features/proposals.js', webRoot),
  });
  assert.deepEqual(resolveWebAsset('/panels/preview.html', webRoot), {
    relative: 'panels/preview.html',
    assetUrl: new URL('panels/preview.html', webRoot),
  });
  assert.deepEqual(resolveWebAsset('/styles/timeline.css', webRoot), {
    relative: 'styles/timeline.css',
    assetUrl: new URL('styles/timeline.css', webRoot),
  });
  for (const pathname of ['/core/projects.js', '/private/secret.js', '/features/preview.json', '/features/nested/preview.js', '/proposals/controller.css', '/styles/index.html', '/panels/app.js', '/%2e%2e/core/projects.js']) {
    assert.equal(resolveWebAsset(pathname, webRoot), null, pathname);
  }
});
