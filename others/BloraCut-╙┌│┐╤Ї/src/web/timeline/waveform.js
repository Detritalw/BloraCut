// Pure waveform helpers for the BGM editor. Decoding is browser-only and
// injected so tests can run without Web Audio.
export function computeWaveformPeaks(samples, buckets = 64) {
  const count = Number.isSafeInteger(buckets) ? Math.max(1, Math.min(512, buckets)) : 64;
  if (!samples || typeof samples.length !== 'number' || samples.length === 0) return new Array(count).fill(0);
  const bucketSize = samples.length / count;
  const peaks = new Array(count).fill(0);
  let maximum = 0;
  for (let bucket = 0; bucket < count; bucket += 1) {
    const start = Math.floor(bucket * bucketSize);
    const end = Math.max(start + 1, Math.floor((bucket + 1) * bucketSize));
    let peak = 0;
    for (let index = start; index < end && index < samples.length; index += 1) {
      const value = Math.abs(samples[index]);
      if (Number.isFinite(value) && value > peak) peak = value;
    }
    peaks[bucket] = peak;
    if (peak > maximum) maximum = peak;
  }
  return maximum > 0 ? peaks.map((peak) => peak / maximum) : peaks;
}

export function renderWaveformSvg(peaks, { width = 600, height = 48 } = {}) {
  const safePeaks = Array.isArray(peaks) && peaks.length ? peaks : [0];
  const center = height / 2;
  const step = width / safePeaks.length;
  const path = safePeaks.map((peak, index) => {
    const value = Number.isFinite(peak) ? Math.max(0, Math.min(1, peak)) : 0;
    const x = (index + 0.5) * step;
    const half = Math.max(0.5, value * (height / 2 - 2));
    return `M${x.toFixed(1)} ${(center - half).toFixed(1)}V${(center + half).toFixed(1)}`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="配乐波形预览"><path d="${path}"></path></svg>`;
}

export async function decodeWaveformPeaks(url, { fetchImpl = globalThis.fetch, AudioContextImpl = globalThis.AudioContext ?? globalThis.webkitAudioContext, buckets = 64, signal } = {}) {
  if (typeof fetchImpl !== 'function' || typeof AudioContextImpl !== 'function') throw new Error('当前浏览器不支持解码波形。');
  const response = await fetchImpl(url, { signal, credentials: 'same-origin' });
  if (!response?.ok) throw new Error(`无法读取音频（${response?.status ?? '网络错误'}）。`);
  const data = await response.arrayBuffer();
  const context = new AudioContextImpl();
  try {
    const audioBuffer = await context.decodeAudioData(data);
    if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') throw new Error('音频解码结果无效。');
    return computeWaveformPeaks(audioBuffer.getChannelData(0), buckets);
  } finally {
    await context.close?.();
  }
}