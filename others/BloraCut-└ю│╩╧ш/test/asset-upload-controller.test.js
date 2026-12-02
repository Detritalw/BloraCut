import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssetUploadController } from '../src/web/assets/upload-controller.js';

test('asset upload controller sends binary upload and refreshes its project', async () => {
  const calls = [];
  const events = [];
  let currentProject = { projectId: 'prj_one' };
  const controller = createAssetUploadController({
    getProject: () => currentProject,
    upload: async (url, options) => {
      calls.push([url, options]);
      return { ok: true, json: async () => ({ asset: { assetId: 'ast_one' } }) };
    },
    openProject: async (id) => events.push(['open', id]),
    previewAsset: (id) => events.push(['preview', id]),
    report: (error) => events.push(['error', error.message]),
    onState: (state) => events.push(['state', state]),
  });
  const asset = await controller.uploadFile({ name: 'clip.mp4', size: 12 });
  assert.equal(asset.assetId, 'ast_one');
  assert.equal(calls[0][0], '/api/projects/prj_one/assets/upload');
  assert.equal(calls[0][1].headers['content-type'], 'application/octet-stream');
  assert.equal(calls[0][1].headers['x-file-name'], 'clip.mp4');
  assert.deepEqual(events, [['state', 'uploading'], ['open', 'prj_one'], ['preview', 'ast_one'], ['state', 'idle']]);
  assert.equal(controller.isUploading(), false);
});

test('asset upload controller allows only one pending upload', async () => {
  let resolveUpload;
  const errors = [];
  const controller = createAssetUploadController({
    getProject: () => ({ projectId: 'prj_one' }),
    upload: () => new Promise((resolve) => { resolveUpload = resolve; }),
    openProject: async () => {},
    previewAsset: () => {},
    report: (error) => errors.push(error.message),
  });
  const first = controller.uploadFile({ name: 'first.mp4', size: 1 });
  assert.equal(await controller.uploadFile({ name: 'second.mp4', size: 1 }), null);
  assert.match(errors[0], /正在上传另一个文件/);
  resolveUpload({ ok: true, json: async () => ({ asset: { assetId: 'ast_one' } }) });
  await first;
});

test('asset upload controller rejects oversized files and ignores late project refresh', async () => {
  let currentProject = { projectId: 'prj_one' };
  const errors = [];
  const opened = [];
  const controller = createAssetUploadController({
    getProject: () => currentProject,
    upload: async () => {
      currentProject = { projectId: 'prj_two' };
      return { ok: true, json: async () => ({ asset: { assetId: 'ast_old' } }) };
    },
    openProject: async (id) => opened.push(id),
    previewAsset: () => assert.fail('must not preview into a different project'),
    report: (error) => errors.push(error.message),
    maxBytes: 4,
  });
  assert.equal(await controller.uploadFile({ name: 'large.mp4', size: 5 }), null);
  assert.equal(errors.length, 1);
  currentProject = { projectId: 'prj_one' };
  const result = await controller.uploadFile({ name: 'small.mp4', size: 4 });
  assert.equal(result.assetId, 'ast_old');
  assert.deepEqual(opened, []);
});
