import test from 'node:test';
import assert from 'node:assert/strict';

test('media compatibility facade explicitly preserves its public exports', async () => {
  const facade = await import('../src/core/media.js');
  assert.equal(typeof facade.createMediaService, 'function');
  assert.equal(typeof facade.MediaError, 'function');
  assert.equal(facade.supportedMediaTypes.get('.mp4').mime, 'video/mp4');
  assert.equal(facade.supportedMediaTypes.get('.ogg').kind, 'audio');
});

test('managed storage-name contract accepts only supported asset-bound filenames', async () => {
  const { isManagedMediaStorageName, isStorageNameForAsset } = await import('../src/core/media/types.js');
  assert.equal(isManagedMediaStorageName('ast_1234-abcd.mp4'), true);
  assert.equal(isManagedMediaStorageName('../ast_1234-abcd.mp4'), false);
  assert.equal(isStorageNameForAsset('ast_1234-abcd.mp4', 'ast_1234-abcd'), true);
  assert.equal(isStorageNameForAsset('ast_other.mp4', 'ast_1234-abcd'), false);
});
