import { AnalysisError } from './errors.js';
import { HEIGHT, WIDTH, isFiniteMetricValue } from './contract.js';

export const SIGNATURE_COLUMNS = 16;
export const SIGNATURE_ROWS = 9;
export const FLAT_GRADIENT_LIMIT = 0.06;
const CONTRAST_NORMALIZER = 0.5;
const SHARPNESS_NORMALIZER = 0.5;
const NOISE_NORMALIZER = 0.1;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function measureFrame(buffer, width = WIDTH, height = HEIGHT) {
  const expected = width * height * 3;
  if (!Buffer.isBuffer(buffer) || buffer.length !== expected) throw new AnalysisError('INVALID_FRAME_BYTES', '抽样帧字节数不符合预期。');
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 3 || height < 3 || width > WIDTH || height > HEIGHT) {
    throw new AnalysisError('INVALID_FRAME_BYTES', '抽样帧尺寸不符合契约。');
  }
  const pixels = width * height;
  const luma = new Float64Array(pixels);
  let brightnessTotal = 0;
  let saturationTotal = 0;
  let temperatureTotal = 0;
  for (let index = 0, offset = 0; index < pixels; index += 1, offset += 3) {
    const red = buffer[offset] / 255;
    const green = buffer[offset + 1] / 255;
    const blue = buffer[offset + 2] / 255;
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    luma[index] = luminance;
    brightnessTotal += luminance;
    saturationTotal += maximum === 0 ? 0 : (maximum - minimum) / maximum;
    temperatureTotal += (red - blue) / (red + blue + 1e-6);
  }
  const brightness = brightnessTotal / pixels;
  const saturation = saturationTotal / pixels;
  const temperature = clamp(temperatureTotal / pixels, -1, 1);

  let squaredDeviation = 0;
  for (let index = 0; index < pixels; index += 1) {
    const delta = luma[index] - brightness;
    squaredDeviation += delta * delta;
  }
  const contrast = clamp(Math.sqrt(squaredDeviation / pixels) / CONTRAST_NORMALIZER, 0, 1);

  let gradientTotal = 0;
  let gradientCount = 0;
  let noiseTotal = 0;
  let noiseCount = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      const center = luma[index];
      const gradient = Math.abs(luma[index + 1] - center) + Math.abs(luma[index + width] - center);
      gradientTotal += gradient;
      gradientCount += 1;
      if (gradient <= FLAT_GRADIENT_LIMIT) {
        const average = (luma[index - width - 1] + luma[index - width] + luma[index - width + 1]
          + luma[index - 1] + center + luma[index + 1]
          + luma[index + width - 1] + luma[index + width] + luma[index + width + 1]) / 9;
        noiseTotal += Math.abs(center - average);
        noiseCount += 1;
      }
    }
  }
  const sharpness = gradientCount ? clamp(gradientTotal / gradientCount / SHARPNESS_NORMALIZER, 0, 1) : 0;
  const noise = noiseCount ? clamp(noiseTotal / noiseCount / NOISE_NORMALIZER, 0, 1) : 0;

  return {
    brightness,
    saturation,
    contrast,
    temperature,
    sharpness,
    noise,
    signature: buildSignature(luma, width, height),
  };
}

export function measureRgb24(buffer, width = WIDTH, height = HEIGHT) {
  const { signature: _signature, ...metrics } = measureFrame(buffer, width, height);
  return metrics;
}

export function buildSignature(luma, width, height) {
  const columns = Math.min(SIGNATURE_COLUMNS, width);
  const rows = Math.min(SIGNATURE_ROWS, height);
  const totals = new Array(columns * rows).fill(0);
  const counts = new Array(columns * rows).fill(0);
  for (let y = 0; y < height; y += 1) {
    const cellRow = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x += 1) {
      const cellColumn = Math.min(columns - 1, Math.floor((x * columns) / width));
      const cell = cellRow * columns + cellColumn;
      totals[cell] += luma[y * width + x];
      counts[cell] += 1;
    }
  }
  return totals.map((total, index) => counts[index] ? total / counts[index] : 0);
}

export function calculateSceneChanges(frames, sampleTimesSec = [], threshold = 0.18) {
  if (!Array.isArray(frames) || frames.length === 0) return { sceneChange: 0, sceneChangeCount: 0, sceneChanges: [] };
  const changes = [];
  let maximum = 0;
  for (let index = 1; index < frames.length; index += 1) {
    const previous = frames[index - 1]?.signature;
    const current = frames[index]?.signature;
    if (!Array.isArray(previous) || !Array.isArray(current) || previous.length !== current.length || previous.length === 0) {
      throw new AnalysisError('INVALID_METRICS', '帧签名不可用于场景变化计算。');
    }
    const delta = previous.reduce((total, value, cell) => total + Math.abs(value - current[cell]), 0) / previous.length;
    maximum = Math.max(maximum, delta);
    if (delta >= threshold) {
      const atSec = Number.isFinite(sampleTimesSec[index]) ? sampleTimesSec[index] : index;
      changes.push({ fromSample: index - 1, toSample: index, atSec, delta });
    }
  }
  return { sceneChange: clamp(maximum, 0, 1), sceneChangeCount: changes.length, sceneChanges: changes };
}

export function sceneChangeLimitations(sceneChangeCount) {
  return sceneChangeCount > 0
    ? [`Detected ${sceneChangeCount} sampled interval(s) with a large luma change; one global look may not suit the whole asset.`]
    : [];
}

export function validateFrameMetrics(metrics) {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) return false;
  return Object.entries(metrics).every(([key, value]) => key === 'signature' || isFiniteMetricValue(key, value));
}