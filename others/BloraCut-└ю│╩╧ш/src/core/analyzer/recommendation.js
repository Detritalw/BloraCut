import { METRIC_DEFINITIONS, PRESET_TITLES, REQUIRED_METRIC_KEYS, RECOMMENDATION_SCHEMA_VERSION, isFiniteMetricValue } from './contract.js';
import { createStructuredEffect, EFFECT_REGISTRY_VERSION } from './effects.js';

export const DEFAULT_RECOMMENDATION_THRESHOLDS = Object.freeze({
  lowBrightness: 0.32,
  highBrightness: 0.75,
  lowSaturation: 0.22,
  highSaturation: 0.82,
  lowContrast: 0.16,
  highContrast: 0.76,
  warmCast: 0.3,
  coolCast: -0.3,
  lowSharpness: 0.12,
  minSharpnessContrast: 0.08,
  minDetailContrast: 0.02,
  minDetailSharpness: 0.01,
  highNoise: 0.45,
  sceneChange: 0.18,
});
const THRESHOLD_KEYS = Object.keys(DEFAULT_RECOMMENDATION_THRESHOLDS);
const EFFECT_ORDER = ['brightnessContrast', 'saturation', 'temperatureTint', 'sharpen'];
const POLICY_LIMITATIONS = Object.freeze([
  'Thresholds are a deterministic technical policy, not perceptual color grading or scene understanding.',
  'Recommendations are advisory only: they never modify the timeline, revision, Agent transcript or renderer.',
  'Structured effects use the shared Effect shape {effectId, type, params, keyframes}; renderer command generation is out of scope.',
]);

export function validateMeasuredMetrics(metrics, { required = REQUIRED_METRIC_KEYS } = {}) {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics) || !Array.isArray(required) || required.some((key) => !METRIC_DEFINITIONS[key])) {
    return { ok: false, complete: false, missing: [...required], invalid: [], schemaVersion: RECOMMENDATION_SCHEMA_VERSION, limitations: ['invalid metrics contract'] };
  }
  const missing = [];
  const invalid = [];
  for (const [key, value] of Object.entries(metrics)) {
    if (!isFiniteMetricValue(key, value)) invalid.push(key);
  }
  for (const key of required) if (!(key in metrics)) missing.push(key);
  return {
    ok: true,
    complete: missing.length === 0 && invalid.length === 0,
    missing,
    invalid,
    schemaVersion: RECOMMENDATION_SCHEMA_VERSION,
    limitations: ['Metrics are normalized technical proxies; measured fields depend on the sampling method.'],
  };
}

export function normalizeRecommendationThresholds(input = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('recommendation thresholds must be an object');
  const thresholds = { ...DEFAULT_RECOMMENDATION_THRESHOLDS };
  for (const key of THRESHOLD_KEYS) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== 'number' || !Number.isFinite(input[key])) throw new TypeError(`threshold ${key} must be finite`);
    thresholds[key] = input[key];
  }
  if (thresholds.lowBrightness >= thresholds.highBrightness) throw new TypeError('lowBrightness must be below highBrightness');
  if (thresholds.lowSaturation >= thresholds.highSaturation) throw new TypeError('lowSaturation must be below highSaturation');
  if (thresholds.lowContrast >= thresholds.highContrast) throw new TypeError('lowContrast must be below highContrast');
  if (thresholds.coolCast >= thresholds.warmCast) throw new TypeError('coolCast must be below warmCast');
  return Object.freeze(thresholds);
}

function combined(drafts, type, params) {
  drafts[type] = { ...(drafts[type] ?? {}), ...params };
}

function unavailable(validation, thresholds, reasons, limitations) {
  return {
    ok: true,
    schemaVersion: RECOMMENDATION_SCHEMA_VERSION,
    effectRegistryVersion: EFFECT_REGISTRY_VERSION,
    actionable: false,
    presetId: 'insufficient-metrics',
    presetTitle: PRESET_TITLES['insufficient-metrics'],
    presetIds: [],
    recommendationId: 'insufficient-metrics',
    structuredEffect: null,
    structuredEffects: [],
    reasons,
    confidence: 0,
    thresholds,
    validation,
    limitations: [...validation.limitations, ...limitations],
  };
}

export function recommendMeasuredLook(metrics, { thresholds } = {}) {
  const limits = normalizeRecommendationThresholds(thresholds);
  const validation = validateMeasuredMetrics(metrics);
  const missingRequired = validation.missing.length > 0 || validation.invalid.some((key) => REQUIRED_METRIC_KEYS.includes(key));
  if (!validation.ok || missingRequired) {
    return unavailable(validation, limits, ['必需指标缺失或无效，暂不生成可操作建议。'], [...POLICY_LIMITATIONS]);
  }

  const drafts = {};
  const reasons = [];
  const presetIds = [];
  const read = (key) => (isFiniteMetricValue(key, metrics[key]) ? metrics[key] : null);
  const push = (presetId, type, params, reason) => {
    presetIds.push(presetId);
    combined(drafts, type, params);
    reasons.push(reason);
  };

  const contrast = read('contrast');
  const sharpness = read('sharpness');
  const hasVisibleDetail = (contrast === null || contrast >= limits.minDetailContrast)
    && (sharpness === null || sharpness >= limits.minDetailSharpness);
  const brightness = read('brightness');
  if (brightness < limits.lowBrightness) {
    const amount = Math.min(0.25, Math.max(0.04, (limits.lowBrightness - brightness) * 0.9));
    push('low-light-lift', 'brightnessContrast', { brightness: amount },
      `亮度代理 ${brightness.toFixed(2)} 低于阈值 ${limits.lowBrightness.toFixed(2)}，建议小幅提升亮度。`);
  }
  if (brightness > limits.highBrightness) {
    const amount = -Math.min(0.25, Math.max(0.04, (brightness - limits.highBrightness) * 0.9));
    push('overexposed-soften', 'brightnessContrast', { brightness: amount },
      `亮度代理 ${brightness.toFixed(2)} 高于阈值 ${limits.highBrightness.toFixed(2)}，建议小幅降低亮度。`);
  }

  const saturation = read('saturation');
  if (hasVisibleDetail && saturation < limits.lowSaturation) {
    const amount = Math.min(0.35, Math.max(0.05, (limits.lowSaturation - saturation) * 0.8));
    push('vivid-boost', 'saturation', { amount },
      `饱和度代理 ${saturation.toFixed(2)} 低于阈值 ${limits.lowSaturation.toFixed(2)}，建议轻微增强色彩。`);
  }
  if (saturation > limits.highSaturation) {
    const amount = -Math.min(0.35, Math.max(0.05, (saturation - limits.highSaturation) * 0.8));
    push('desaturate', 'saturation', { amount },
      `饱和度代理 ${saturation.toFixed(2)} 高于阈值 ${limits.highSaturation.toFixed(2)}，建议轻微降低色彩浓度。`);
  }

  if (contrast !== null) {
    if (hasVisibleDetail && brightness > 0.05 && brightness < 0.95 && contrast < limits.lowContrast) {
      const amount = Math.min(0.25, Math.max(0.05, (limits.lowContrast - contrast) * 0.7));
      push('contrast-lift', 'brightnessContrast', { contrast: amount },
        `对比度代理 ${contrast.toFixed(2)} 低于阈值 ${limits.lowContrast.toFixed(2)}，建议增加层次。`);
    }
    if (contrast > limits.highContrast) {
      const amount = -Math.min(0.25, Math.max(0.05, (contrast - limits.highContrast) * 0.7));
      push('contrast-soften', 'brightnessContrast', { contrast: amount },
        `对比度代理 ${contrast.toFixed(2)} 高于阈值 ${limits.highContrast.toFixed(2)}，建议柔化高对比。`);
    }
  }

  const temperature = read('temperature');
  if (hasVisibleDetail && temperature !== null && temperature > limits.warmCast) {
    const amount = -Math.min(0.35, Math.max(0.08, (temperature - limits.warmCast) * 0.6));
    push('warm-cast-neutralize', 'temperatureTint', { temperature: amount },
      `色温偏色代理 ${temperature.toFixed(2)} 偏暖，建议向冷色方向小幅校正。`);
  }
  if (hasVisibleDetail && temperature !== null && temperature < limits.coolCast) {
    const amount = Math.min(0.35, Math.max(0.08, (limits.coolCast - temperature) * 0.6));
    push('cool-cast-neutralize', 'temperatureTint', { temperature: amount },
      `色温偏色代理 ${temperature.toFixed(2)} 偏冷，建议向暖色方向小幅校正。`);
  }

  if (hasVisibleDetail && sharpness !== null && contrast !== null && contrast >= limits.minSharpnessContrast && sharpness < limits.lowSharpness) {
    const amount = Math.min(1.2, Math.max(0.5, 0.5 + (limits.lowSharpness - sharpness) * 2));
    push('clarity-boost', 'sharpen', { amount, radius: 1 },
      `清晰度代理 ${sharpness.toFixed(2)} 偏低且画面有可用层次，建议轻锐化。`);
  }

  const noise = read('noise');
  if (noise !== null && noise >= limits.highNoise) {
    reasons.push(`噪点代理 ${noise.toFixed(2)} 偏高；当前建议目录没有降噪效果，请人工检查素材。`);
  }
  const sceneChange = read('sceneChange');
  if (sceneChange !== null && sceneChange >= limits.sceneChange) {
    reasons.push(`抽样间隔检测到较大画面变化（${sceneChange.toFixed(2)}）；全片统一参数可能不适用于每个场景。`);
  }

  const effects = EFFECT_ORDER.filter((type) => drafts[type]).map((type) => createStructuredEffect(type, drafts[type]));
  const actionable = effects.length > 0;
  const presetId = presetIds[0] ?? (reasons.length > 0 ? 'manual-review' : 'no-change');
  if (reasons.length === 0) reasons.push('当前抽样指标处于建议阈值内，暂不建议调整。');
  const invalidLimitations = validation.invalid.map((key) => `指标 ${key} 无效，未参与建议。`);
  return {
    ok: true,
    schemaVersion: RECOMMENDATION_SCHEMA_VERSION,
    effectRegistryVersion: EFFECT_REGISTRY_VERSION,
    actionable,
    presetId,
    presetTitle: PRESET_TITLES[presetId] ?? PRESET_TITLES['manual-review'],
    presetIds,
    recommendationId: presetId,
    structuredEffect: effects[0] ?? null,
    structuredEffects: effects,
    reasons,
    confidence: actionable ? Math.min(0.75, 0.35 + effects.length * 0.08) : 0,
    thresholds: limits,
    validation,
    limitations: [...validation.limitations, ...invalidLimitations, ...POLICY_LIMITATIONS],
  };
}