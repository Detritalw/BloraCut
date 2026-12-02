import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewPresenter } from '../src/web/preview/presenter.js';

function element() { return { textContent: '', value: '', disabled: false, style: {} }; }

test('preview presenter updates playhead without overwriting an actively edited seek control', () => {
  const elements = new Map(['#playhead', '#playheadSeek', '#timelinePlayhead', '#previewState', '#timelinePlay', '#timelinePause', '#previewPlaceholder'].map((selector) => [selector, element()]));
  const seek = elements.get('#playheadSeek');
  const presenter = createPreviewPresenter({ documentRef: { activeElement: seek }, select: (selector) => elements.get(selector) });

  presenter.renderTime(65.25);
  assert.equal(elements.get('#playhead').textContent, '01:05.3');
  assert.equal(seek.value, '');
  assert.equal(elements.get('#timelinePlayhead').style.left, '870px');

  presenter.renderState({ state: 'unsupported', message: '不支持该序列' });
  assert.equal(elements.get('#previewState').textContent, '该时间线超出试听子集');
  assert.equal(elements.get('#timelinePlay').disabled, true);
  assert.equal(elements.get('#previewPlaceholder').textContent, '不支持该序列');
});
