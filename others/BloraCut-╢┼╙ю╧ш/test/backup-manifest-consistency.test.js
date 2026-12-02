import test from 'node:test';
import assert from 'node:assert/strict';
import { validateManifestAssets } from '../src/core/backup/manifest-consistency.js';

const document = {
  schemaVersion: 0,
  projects: [{
    projectId: 'prj_one',
    assets: [
      { assetId: 'ast_1234', kind: 'video', status: 'ready', storageName: 'ast_1234.mp4' },
      { assetId: 'ast_missing', kind: 'video', status: 'registered' },
    ],
    timeline: { tracks: [] },
  }],
};

const manifest = {
  assets: [
    { projectId: 'prj_one', assetId: 'ast_1234', storageName: 'ast_1234.mp4', status: 'referenced' },
    { projectId: 'prj_one', assetId: 'ast_missing', status: 'unresolved-metadata-only' },
  ],
  files: [{
    path: 'media/ast_1234.mp4',
    category: 'media',
    projectId: 'prj_one',
    assetId: 'ast_1234',
    storageName: 'ast_1234.mp4',
  }],
};

test('manifest asset inventory matches referenced media and metadata-only assets', () => {
  assert.deepEqual(validateManifestAssets(document, manifest), []);
});

test('manifest consistency reports missing, unreferenced and mismatched assets', () => {
  const issues = validateManifestAssets(document, {
    assets: [],
    files: [{ path: 'media/ast_orphan.mp4', category: 'media' }],
  });
  assert.ok(issues.some((issue) => issue.code === 'ASSET_MANIFEST_MISMATCH'));
  assert.ok(issues.some((issue) => issue.code === 'REFERENCED_MEDIA_NOT_LISTED'));
  assert.ok(issues.some((issue) => issue.code === 'UNREFERENCED_MEDIA_MEMBER'));
});
