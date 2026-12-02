import test from 'node:test';
import assert from 'node:assert/strict';

test('renderer compatibility facade exposes only its composition API and error type', async () => {
  const facade = await import('../src/core/renderer.js');
  assert.deepEqual(Object.keys(facade).sort(), ['RenderError', 'createRenderer'].sort());
});
