import test from 'node:test';
import assert from 'node:assert/strict';

test('media compatibility facade explicitly preserves its public exports', async () => {
  const facade = await import('../src/core/media.js');
  assert.equal(typeof facade.createMediaService, 'function');
  assert.equal(typeof facade.MediaError, 'function');
  assert.equal(facade.supportedMediaTypes.get('.mp4').mime, 'video/mp4');
  assert.equal(facade.supportedMediaTypes.get('.ogg').kind, 'audio');
});
