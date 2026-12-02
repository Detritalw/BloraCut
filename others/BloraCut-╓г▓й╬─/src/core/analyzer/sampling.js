import { AnalysisError } from './errors.js';

export const SAMPLE_COUNT = 5;
export const WIDTH = 160;
export const HEIGHT = 90;
export const BYTES_PER_SAMPLE = WIDTH * HEIGHT * 3;
export const MAX_OUTPUT_BYTES = SAMPLE_COUNT * BYTES_PER_SAMPLE;

export function median(values) {
  if (!Array.isArray(values) || values.length === 0 || values.some((value) => !Number.isFinite(value))) {
    throw new AnalysisError('INVALID_METRICS', '无法对空值或无效指标计算中位数。');
  }
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}

export function measureRgb24(buffer, width = WIDTH, height = HEIGHT) {
  const expected = width * height * 3;
  if (!Buffer.isBuffer(buffer) || buffer.length !== expected) throw new AnalysisError('INVALID_FRAME_BYTES', '抽样帧字节数不符合预期。');
  let luminanceTotal = 0;
  let saturationTotal = 0;
  const pixels = width * height;
  for (let offset = 0; offset < buffer.length; offset += 3) {
    const red = buffer[offset] / 255;
    const green = buffer[offset + 1] / 255;
    const blue = buffer[offset + 2] / 255;
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    luminanceTotal += 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    saturationTotal += maximum === 0 ? 0 : (maximum - minimum) / maximum;
  }
  return { brightness: luminanceTotal / pixels, saturation: saturationTotal / pixels };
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
  return { brightness: median(frames.map((frame) => frame.brightness)), saturation: median(frames.map((frame) => frame.saturation)) };
}
