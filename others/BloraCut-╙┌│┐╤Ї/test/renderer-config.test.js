import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderer } from '../src/core/renderer.js';

test('renderer validates output size limits at construction', () => {
  for (const maxOutputBytes of [0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => createRenderer({ maxOutputBytes }), /maxOutputBytes/);
  }
  assert.doesNotThrow(() => createRenderer({ maxOutputBytes: 1 }));
});
