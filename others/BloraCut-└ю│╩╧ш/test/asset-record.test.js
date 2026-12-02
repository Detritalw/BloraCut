import test from 'node:test';
import assert from 'node:assert/strict';
import { addImportedAssetRecord, addRegisteredAsset, removeAssetRecord } from '../src/core/projects/asset-record.js';

test('asset record helpers create registered/imported records and remove by identity', () => {
  const project = { assets: [], auditLog: [] };
  const registered = addRegisteredAsset(project, { kind: 'video', displayName: ' clip.mp4 ', durationSec: 4 });
  assert.equal(registered.displayName, 'clip.mp4');
  const assetId = 'ast_1234abcd-1234-1234-1234-123456789abc';
  const storageName = `${assetId}.wav`;
  const imported = addImportedAssetRecord(project, { assetId, kind: 'audio', displayName: 'music.wav', status: 'ready', durationSec: 3, mimeType: 'audio/wav', byteSize: 5, format: 'wav', streams: [], storageName });
  assert.equal(imported.storageName, storageName);
  assert.equal(project.assets.length, 2);
  assert.equal(removeAssetRecord(project, imported.assetId).asset, imported);
  assert.deepEqual(project.assets, [registered]);
});
