import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTimeline } from '../src/web/timeline/presenter.js';

const project = {
  assets: [{ assetId: 'ast_video', displayName: '<clip>' }],
  timeline: {
    tracks: [{
      trackId: 'trk_video',
      name: '<video>',
      clips: [{
        clipId: 'clip_1',
        assetId: 'ast_video',
        sourceInSec: 1,
        sourceOutSec: 5,
        timelineStartSec: 2,
        speed: { rate: 2 },
      }],
    }],
  },
};

test('timeline presenter escapes labels and renders clips at scaled timeline offsets', () => {
  const markup = renderTimeline(project);
  assert.match(markup, /&lt;video&gt;/);
  assert.match(markup, /&lt;clip&gt;/);
  assert.match(markup, /left:111px;width:48px/);
  assert.match(markup, /data-preview-clip="clip_1"/);
});

test('timeline presenter renders empty state and empty tracks independently', () => {
  assert.match(renderTimeline({ assets: [], timeline: { tracks: [] } }), /添加视频或音频轨道开始编辑/);
  const markup = renderTimeline({
    assets: [],
    timeline: { tracks: [{ trackId: 'trk_empty', name: 'Video', clips: [] }] },
  });
  assert.match(markup, /从左侧素材库登记后添加片段/);
});
