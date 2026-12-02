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
        effects: [{ effectId: 'basic-color', type: 'basicColor', params: { brightness: 0.1, contrast: 0, saturation: 0, temperature: 0, sharpen: 0 } }],
      }],
    }],
  },
};

test('timeline presenter escapes labels and renders clips at scaled timeline offsets', () => {
  const markup = renderTimeline(project, { selectedClipId: 'clip_1' });
  assert.match(markup, /&lt;video&gt;/);
  assert.match(markup, /&lt;clip&gt;/);
  assert.match(markup, /left:111px;width:48px/);
  assert.match(markup, /data-preview-clip="clip_1"/);
  assert.match(markup, /class="clip selected"/);
  assert.match(markup, /aria-pressed="true"/);
  assert.match(markup, /2× · 调色/);
});

test('timeline presenter renders empty state and empty tracks independently', () => {
  assert.match(renderTimeline({ assets: [], timeline: { tracks: [] } }), /添加视频或音频轨道开始编辑/);
  const markup = renderTimeline({
    assets: [],
    timeline: { tracks: [{ trackId: 'trk_empty', name: 'Video', clips: [] }] },
  });
  assert.match(markup, /从左侧素材库登记后添加片段/);
});
