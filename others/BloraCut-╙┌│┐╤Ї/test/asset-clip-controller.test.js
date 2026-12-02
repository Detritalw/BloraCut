import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssetClipController } from '../src/web/timeline/asset-clip-controller.js';

function project() {
  return {
    projectId: 'prj_one', revision: 7,
    assets: [{ assetId: 'ast_video', kind: 'video', durationSec: 4 }],
    timeline: { tracks: [{ trackId: 'trk_video', kind: 'video', clips: [{ timelineStartSec: 0, sourceInSec: 0, sourceOutSec: 2, speed: { rate: 1 } }] }] },
  };
}

test('asset clip command submits against the latest queued project and appends after existing clips', async () => {
  const current = project();
  let submitted;
  let updated;
  const controller = createAssetClipController({
    api: async (url, options) => { submitted = { url, body: JSON.parse(options.body) }; return { project: { ...current, revision: 8 } }; },
    mutateProject: (operation) => operation(current),
    setProject: (value) => { updated = value; },
    openProject: async () => {},
    report: () => {},
  });

  await controller.addAsset('ast_video');
  assert.equal(submitted.url, '/api/projects/prj_one/operations');
  assert.deepEqual(submitted.body, { baseRevision: 7, operation: { op: 'clip.add', trackId: 'trk_video', assetId: 'ast_video', sourceInSec: 0, sourceOutSec: 4, timelineStartSec: 2 } });
  assert.equal(updated.revision, 8);
});

test('asset clip command refreshes on revision conflict and reports retry guidance', async () => {
  let refreshed = false;
  let reported;
  const controller = createAssetClipController({
    api: async () => { throw Object.assign(new Error('conflict'), { code: 'REVISION_CONFLICT' }); },
    mutateProject: (operation) => operation(project()),
    setProject: () => assert.fail('conflicting response must not replace current project'),
    openProject: async (projectId) => { refreshed = projectId === 'prj_one'; },
    report: (error) => { reported = error; },
  });

  assert.equal(await controller.addAsset('ast_video'), null);
  assert.equal(refreshed, true);
  assert.match(reported.message, /请重试/);
});
