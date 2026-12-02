import { validateStore } from './store-validation.js';

function assetKey(asset) {
  return `${asset.projectId}\0${asset.assetId}\0${asset.storageName ?? ''}\0${asset.status}`;
}
function referenceKey(asset) {
  return `${asset.projectId}\0${asset.assetId}\0${asset.storageName}`;
}
export function validateManifestAssets(document, manifest) {
  const allAssetRefs = validateStore(document);
  const sourceAssets = new Set(allAssetRefs.map(assetKey));
  const manifestAssets = new Set(manifest.assets.map(assetKey));
  const issues = [];
  if (sourceAssets.size !== manifestAssets.size || [...sourceAssets].some((key) => !manifestAssets.has(key))) {
    issues.push({ code: 'ASSET_MANIFEST_MISMATCH', path: 'manifest.json' });
  }

  const assetRefs = allAssetRefs.filter((asset) => asset.status === 'referenced');
  const manifestRefs = manifest.assets.filter((asset) => asset.status === 'referenced');
  const expectedMembers = new Set(assetRefs.map((asset) => `media/${asset.storageName}`));
  const listedMedia = manifest.files.filter((file) => file.category === 'media');
  const listedMembers = new Set(listedMedia.map((file) => file.path));
  for (const member of expectedMembers) {
    if (!listedMembers.has(member)) issues.push({ code: 'REFERENCED_MEDIA_NOT_LISTED', path: member });
  }
  for (const member of listedMembers) {
    if (!expectedMembers.has(member)) issues.push({ code: 'UNREFERENCED_MEDIA_MEMBER', path: member });
  }

  const expectedReferences = new Set(assetRefs.map(referenceKey));
  const listedReferences = new Set(listedMedia.map(referenceKey));
  for (const reference of expectedReferences) {
    if (!listedReferences.has(reference)) issues.push({ code: 'ASSET_MANIFEST_MISMATCH', path: 'manifest.json' });
  }
  for (const reference of listedReferences) {
    if (!expectedReferences.has(reference)) issues.push({ code: 'ASSET_MANIFEST_MISMATCH', path: 'manifest.json' });
  }
  if (manifestRefs.length !== assetRefs.length) {
    issues.push({ code: 'ASSET_MANIFEST_MISMATCH', path: 'manifest.json' });
  }
  return issues;
}
