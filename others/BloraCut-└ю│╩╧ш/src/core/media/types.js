export const MEDIA_TYPES = new Map([
  ['.mp4', { mime: 'video/mp4', kind: 'video' }],
  ['.mov', { mime: 'video/quicktime', kind: 'video' }],
  ['.webm', { mime: 'video/webm', kind: 'video' }],
  ['.mkv', { mime: 'video/x-matroska', kind: 'video' }],
  ['.mp3', { mime: 'audio/mpeg', kind: 'audio' }],
  ['.wav', { mime: 'audio/wav', kind: 'audio' }],
  ['.m4a', { mime: 'audio/mp4', kind: 'audio' }],
  ['.ogg', { mime: 'audio/ogg', kind: 'audio' }],
]);

export const MEDIA_STORAGE_NAME = /^ast_[a-f0-9-]+\.(mp4|mov|webm|mkv|mp3|wav|m4a|ogg)$/;

export function isManagedMediaStorageName(storageName) {
  return typeof storageName === 'string' && MEDIA_STORAGE_NAME.test(storageName);
}

export function isStorageNameForAsset(storageName, assetId) {
  return isManagedMediaStorageName(storageName) && typeof assetId === 'string' && storageName.startsWith(`${assetId}.`);
}
