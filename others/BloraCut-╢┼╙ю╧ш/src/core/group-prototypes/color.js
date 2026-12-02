import { PROTOTYPE_VERSION, failure, validNumber } from './shared.js';

// Base color policy is shared with the production module; metrics/recommendation
// below remain experimental analysis helpers.
export * from '../speed-color/color.js';

const METRIC_LIMITS = { brightness: [0, 1], saturation: [0, 1], contrast: [0, 1], temperature: [-1, 1] };
const REQUIRED_RECOMMENDATION_METRICS = ['brightness', 'saturation'];

export function normalizeColorDraft(input, ranges, { mode = 'reject' } = {}) {
  if (!input || typeof input !== 'object' || !ranges || typeof ranges !== 'object') return failure('INVALID_INPUT', 'Color input and ranges are required.');
  if (!['reject', 'clamp'].includes(mode)) return failure('INVALID_MODE', 'Mode must be reject or clamp.');
  const values = {};
  const adjusted = [];
  for (const key of ['brightness', 'contrast', 'saturation', 'temperature']) {
    const range = ranges[key];
    const value = input[key] ?? range?.default;
    if (!range || !validNumber(range.min) || !validNumber(range.max) || range.min > range.max || !validNumber(value)) return failure('INVALID_COLOR_PARAMETER', `Missing or invalid range/value for ${key}.`);
    if (value < range.min || value > range.max) {
      if (mode === 'reject') return failure('COLOR_OUT_OF_RANGE', `${key} is outside the caller-supplied range.`);
      values[key] = Math.max(range.min, Math.min(range.max, value));
      adjusted.push(key);
    } else values[key] = value;
  }
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, values, adjusted, units: 'caller-defined' };
}

export function validateImageMetrics(metrics, { required = Object.keys(METRIC_LIMITS) } = {}) {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics) || !Array.isArray(required) || required.some((key) => !(key in METRIC_LIMITS))) return { ok: false, prototypeVersion: PROTOTYPE_VERSION, complete: false, missing: [...required], invalid: [], limitations: ['invalid metrics contract'] };
  const missing = [];
  const invalid = [];
  for (const [key, value] of Object.entries(metrics)) {
    const range = METRIC_LIMITS[key];
    if (!range || !validNumber(value) || value < range[0] || value > range[1]) invalid.push(key);
  }
  for (const key of required) if (!(key in metrics)) missing.push(key);
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, complete: missing.length === 0 && invalid.length === 0, missing, invalid, limitations: ['metrics use prototype normalized ranges; measured fields depend on analysis method'] };
}

export function recommendLook(metrics, thresholds = {}) {
  const validity = validateImageMetrics(metrics, { required: REQUIRED_RECOMMENDATION_METRICS });
  if (!validity.complete) return { ok: true, prototypeVersion: PROTOTYPE_VERSION, actionable: false, recommendationId: null, params: null, reasons: ['必需指标缺失或无效，暂不生成可操作建议。'], confidence: 0, limitations: validity.limitations, validation: validity };
  const limits = {
    lowBrightness: thresholds.lowBrightness ?? 0.35,
    highBrightness: thresholds.highBrightness ?? 0.75,
    lowSaturation: thresholds.lowSaturation ?? 0.25,
    highContrast: thresholds.highContrast ?? 0.75,
  };
  if (Object.values(limits).some((value) => !validNumber(value))) return failure('INVALID_THRESHOLDS', 'Recommendation thresholds must be finite.');
  const reasons = [];
  const params = { brightness: 0, contrast: 1, saturation: 1, temperature: 0 };
  if (metrics.brightness < limits.lowBrightness) { params.brightness = Math.min(0.2, limits.lowBrightness - metrics.brightness); reasons.push('画面整体偏暗，可尝试小幅提升亮度。'); }
  if (metrics.brightness > limits.highBrightness) { params.brightness = -Math.min(0.2, metrics.brightness - limits.highBrightness); reasons.push('画面整体偏亮，可尝试小幅降低亮度。'); }
  if (metrics.saturation < limits.lowSaturation) { params.saturation = Math.min(1.25, 1 + limits.lowSaturation - metrics.saturation); reasons.push('色彩饱和度偏低，可尝试轻微增强。'); }
  if (validNumber(metrics.contrast) && metrics.contrast > limits.highContrast) { params.contrast = Math.max(0.8, 1 - (metrics.contrast - limits.highContrast) * 0.5); reasons.push('对比度偏高，可尝试轻微降低。'); }
  const actionable = reasons.length > 0;
  if (reasons.length === 0) reasons.push('当前指标处于演示阈值内，暂不建议调整。');
  return { ok: true, prototypeVersion: PROTOTYPE_VERSION, actionable, recommendationId: actionable ? 'basic-look-adjustment' : 'no-change', params, reasons, confidence: 0.35, limitations: ['deterministic threshold demo only', 'not derived from decoding or visual understanding'] };
}
