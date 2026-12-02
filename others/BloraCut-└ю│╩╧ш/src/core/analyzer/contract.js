// Versioned contract for measured frame metrics and analysis sampling.
// Units/ranges here are the single source of truth for the analyzer and
// recommendation policy; docs/filter-analysis.md explains the tradeoffs.

export const ANALYSIS_SCHEMA_VERSION = 1;
export const ANALYSIS_METHOD_VERSION = 'rgb24-sampled-v1';
export const RECOMMENDATION_SCHEMA_VERSION = 1;

export const METRIC_KEYS = Object.freeze([
  'brightness',
  'saturation',
  'contrast',
  'temperature',
  'sharpness',
  'noise',
  'sceneChange',
]);
export const REQUIRED_METRIC_KEYS = Object.freeze(['brightness', 'saturation']);

export const PRESET_TITLES = Object.freeze({
  'low-light-lift': '提亮暗部',
  'overexposed-soften': '压暗高光',
  'vivid-boost': '增强色彩',
  desaturate: '降低过饱和',
  'contrast-soften': '柔化高对比',
  'contrast-lift': '增强层次',
  'warm-cast-neutralize': '校正暖偏色',
  'cool-cast-neutralize': '校正冷偏色',
  'clarity-boost': '轻锐化',
  'manual-review': '需要人工复核',
  'no-change': '无需调整',
  'insufficient-metrics': '指标不足',
});

export const METRIC_DEFINITIONS = Object.freeze({
  brightness: { title: '亮度代理', unit: 'Rec.709 luma, normalized 0–1', range: [0, 1] },
  saturation: { title: '饱和度代理', unit: 'mean HSV S, normalized 0–1', range: [0, 1] },
  contrast: { title: '对比度代理', unit: 'RMS luma deviation / 0.5, normalized 0–1', range: [0, 1] },
  temperature: { title: '色温偏色代理', unit: 'normalized R−B cast, −1 cool … +1 warm', range: [-1, 1] },
  sharpness: { title: '清晰度代理', unit: 'mean adjacent luma gradient / 0.5, normalized 0–1', range: [0, 1] },
  noise: { title: '噪点代理', unit: 'flat-region luma residual / 0.1, normalized 0–1', range: [0, 1] },
  sceneChange: { title: '场景变化代理', unit: 'max mean luma delta between samples, 0–1', range: [0, 1] },
});

export const SAMPLE_COUNT = 5;
export const WIDTH = 160;
export const HEIGHT = 90;
export const BYTES_PER_SAMPLE = WIDTH * HEIGHT * 3;
export const MAX_OUTPUT_BYTES = SAMPLE_COUNT * BYTES_PER_SAMPLE;

export const SAMPLING_CONTRACT = Object.freeze({
  sampleCount: SAMPLE_COUNT,
  frameWidth: WIDTH,
  frameHeight: HEIGHT,
  bytesPerSample: BYTES_PER_SAMPLE,
  maxOutputBytes: MAX_OUTPUT_BYTES,
  strategy: 'up to five evenly spaced nominal frame indexes; VFR may differ',
  estimatedDurationSec: '0.3–2 s typical local decode; capped by the analyzer timeout',
  estimatedCost: 'one bounded FFmpeg process; stdout is capped at exactly five RGB frames',
});

export const ANALYSIS_BUDGET = Object.freeze({
  maxSamples: SAMPLING_CONTRACT.sampleCount,
  width: SAMPLING_CONTRACT.frameWidth,
  height: SAMPLING_CONTRACT.frameHeight,
  maxOutputBytes: SAMPLING_CONTRACT.maxOutputBytes,
  maxDurationSec: 3600,
  timeoutMs: 20_000,
  maxConcurrent: 1,
});

export function isFiniteMetricValue(key, value) {
  const definition = METRIC_DEFINITIONS[key];
  return Boolean(definition) && typeof value === 'number' && Number.isFinite(value)
    && value >= definition.range[0] && value <= definition.range[1];
}

export function metricUnits() {
  return Object.fromEntries(Object.entries(METRIC_DEFINITIONS).map(([key, definition]) => [key, definition.unit]));
}