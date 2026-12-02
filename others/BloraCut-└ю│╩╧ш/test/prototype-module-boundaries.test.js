import test from 'node:test';
import assert from 'node:assert/strict';

test('prototype compatibility facade explicitly re-exports each algorithm family', async () => {
  const facade = await import('../src/core/group-prototypes.js');
  for (const name of ['estimateConstantSpeedDuration', 'normalizeColorDraft', 'validateMusicDraft', 'validateKeyframes']) assert.equal(typeof facade[name], 'function');
});
