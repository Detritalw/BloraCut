import test from 'node:test';
import assert from 'node:assert/strict';
import { addImportedAssetRecord, addRegisteredAsset, removeAssetRecord } from '../src/core/projects/asset-record.js';

test('asset record helpers create registered/imported records and remove by identity', () => {
  const project = { assets: [], auditLog: [] };
  const registered = addRegisteredAsset(project, { kind: 'video', displayName: ' clip.mp4 ', durationSec: 4 });
  assert.equal(registered.displayName, 'clip.mp4');
  const imported = addImportedAssetRecord(project, { assetId: 'ast_import', kind: 'audio', displayName: 'music.wav', status: 'ready', durationSec: 3, mimeType: 'audio/wav', byteSize: 5, format: 'wav', streams: [], storageName: 'ast_import.wav' });
  assert.equal(imported.storageName, 'ast_import.wav');
  assert.equal(project.assets.length, 2);
  assert.equal(removeAssetRecord(project, imported.assetId).asset, imported);
  assert.deepEqual(project.assets, [registered]);
});
