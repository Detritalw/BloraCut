import test from 'node:test';
import assert from 'node:assert/strict';
import { computeWaveformPeaks, decodeWaveformPeaks, renderWaveformSvg } from '../src/web/timeline/waveform.js';

test('waveform peaks bucket and normalize channel samples', () => {
  const peaks = computeWaveformPeaks(Float32Array.from([0, 0.5, -1, 0.25, -0.25, 0.5]), 3);
  assert.equal(peaks.length, 3);
  assert.deepEqual(peaks, [0.5, 1, 0.5]);
  assert.deepEqual(computeWaveformPeaks(new Float32Array(0), 4), [0, 0, 0, 0]);
  assert.deepEqual(computeWaveformPeaks(null, 2), [0, 0]);
  assert.equal(computeWaveformPeaks(new Float32Array(4), 0).length, 1);
});

test('waveform SVG is deterministic, escaped-by-construction and not content-injected', () => {
  const markup = renderWaveformSvg([0, 0.5, 1], { width: 300, height: 40 });
  assert.match(markup, /viewBox="0 0 300 40"/);
  assert.match(markup, /role="img"/);
  assert.match(markup, /aria-label="配乐波形预览"/);
  assert.match(markup, /<path d="M50.0 19.5V20.5/);
  assert.doesNotMatch(renderWaveformSvg([2, -1]), /NaN|Infinity/);
});

test('waveform decoding closes the AudioContext and maps fetch failures', async () => {
  let closed = false;
  class FakeAudioContext {
    async decodeAudioData() { return { getChannelData: () => Float32Array.from([0, 0.5, -1, 0.25]) }; }
    async close() { closed = true; }
  }
  const peaks = await decodeWaveformPeaks('/audio', {
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }),
    AudioContextImpl: FakeAudioContext,
    buckets: 2,
  });
  assert.deepEqual(peaks, [0.5, 1]);
  assert.equal(closed, true);
  await assert.rejects(decodeWaveformPeaks('/audio', { fetchImpl: async () => ({ ok: false, status: 404 }), AudioContextImpl: FakeAudioContext }), /404/);
  await assert.rejects(decodeWaveformPeaks('/audio', { fetchImpl: null, AudioContextImpl: FakeAudioContext }), /不支持解码波形/);
});