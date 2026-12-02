import test from 'node:test';
import assert from 'node:assert/strict';
import { exceedsAssetDuration, validateTimelineOperation } from '../src/api/contracts/timeline-validation.js';

test('timeline operation validator accepts supported operations and rejects invalid ranges', () => {
  assert.equal(validateTimelineOperation({ op: 'track.add', kind: 'video' }), null);
  assert.equal(validateTimelineOperation({ op: 'track.add', kind: 'video', name: 42 }), '操作不在允许范围内或参数无效。');
  assert.equal(validateTimelineOperation(Object.assign([], { op: 'track.add', kind: 'video' })), '操作格式无效。');
  assert.equal(validateTimelineOperation({ op: 'clip.add', trackId: 'trk_one', assetId: 'ast_one', sourceInSec: 1, sourceOutSec: 4, timelineStartSec: 0 }), null);
  assert.equal(validateTimelineOperation({ op: 'clip.remove', clipId: 'clip_one' }), null);
  assert.equal(validateTimelineOperation({ op: 'clip.move', clipId: 'clip_one', timelineStartSec: 2 }), null);
  assert.equal(validateTimelineOperation({ op: 'clip.add', trackId: 'trk_one', assetId: 'ast_one', sourceInSec: 5, sourceOutSec: 4 }), '操作不在允许范围内或参数无效。');
  assert.equal(validateTimelineOperation({ op: 'clip.add', trackId: 'trk_one', assetId: 'ast_one', timelineStartSec: 1e300 }), null);
  assert.equal(validateTimelineOperation({ op: 'clip.move', clipId: 'clip_one', timelineStartSec: 1e300 }), null);
  assert.equal(validateTimelineOperation({ op: 'clip.add', trackId: '', assetId: 'ast_one' }), '操作不在允许范围内或参数无效。');
  assert.equal(validateTimelineOperation({ op: 'clip.add', trackId: 'trk_one', assetId: '' }), '操作不在允许范围内或参数无效。');
  assert.equal(validateTimelineOperation({ op: 'clip.remove', clipId: '' }), '操作不在允许范围内或参数无效。');
  assert.equal(validateTimelineOperation({ op: 'clip.move', clipId: '', timelineStartSec: 1 }), '操作不在允许范围内或参数无效。');
  assert.equal(validateTimelineOperation({ op: 'unknown' }), '操作不在允许范围内或参数无效。');
});

test('timeline asset range check leaves absent metadata unconstrained', () => {
  const operation = { op: 'clip.add', assetId: 'ast_one', sourceOutSec: 12 };
  assert.equal(exceedsAssetDuration(operation, { assets: [{ assetId: 'ast_one', durationSec: 10 }] }), true);
  assert.equal(exceedsAssetDuration(operation, { assets: [{ assetId: 'ast_one' }] }), false);
  assert.equal(exceedsAssetDuration({ op: 'clip.move' }, { assets: [] }), false);
});
