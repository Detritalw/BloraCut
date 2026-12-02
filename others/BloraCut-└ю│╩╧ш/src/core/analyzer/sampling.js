import { AnalysisError } from './errors.js';
import { BYTES_PER_SAMPLE, HEIGHT, MAX_OUTPUT_BYTES, METRIC_KEYS, SAMPLE_COUNT, WIDTH } from './contract.js';

export { BYTES_PER_SAMPLE, HEIGHT, MAX_OUTPUT_BYTES, SAMPLE_COUNT, WIDTH };
export { measureRgb24 } from './metrics.js';

export function median(values) {
  if (!Array.isArray(values) || values.length === 0 || values.some((value) => !Number.isFinite(value))) {
    throw new AnalysisError('INVALID_METRICS', '无法对空值或无效指标计算中位数。');
  }
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}

export function sampleFrameIndexes(durationSec, frameRate) {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || !Number.isFinite(frameRate) || frameRate <= 0) {
    throw new AnalysisError('INVALID_SAMPLING_INPUT', '抽样时长和帧率必须是正的有限数值。');
  }
  const nominalFrames = Math.max(1, Math.floor(durationSec * frameRate));
  const count = Math.min(SAMPLE_COUNT, nominalFrames);
  if (count === 1) return [Math.floor(nominalFrames / 2)];
  return Array.from({ length: count }, (_, index) => Math.floor((index + 1) * nominalFrames / (count + 1)));
}

export function aggregateMetrics(frames) {
  if (!Array.isArray(frames) || frames.length === 0) throw new AnalysisError('INVALID_METRICS', '无法聚合空帧列表。');
  const metrics = {};
  for (const key of METRIC_KEYS) {
    if (key === 'sceneChange') continue;
    const values = frames.map((frame) => frame?.[key]);
    if (values.every((value) => Number.isFinite(value))) metrics[key] = median(values);
  }
  return metrics;
}