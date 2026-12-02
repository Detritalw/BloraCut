import { isStructuredEffect } from '../../core/analyzer/effects.js';

const LEGACY_PARAM_KEYS = new Set(['brightness', 'contrast', 'saturation', 'temperature']);

export function validateAdvisoryRecommendation(advisory) {
  if (advisory.kind !== 'color-recommendation' || advisory.methodVersion !== 'rgb24-sampled-v1' || advisory.status !== 'pending') return '建议类型、版本或状态无效。';
  const recommendation = advisory.recommendation;
  if (!recommendation?.actionable) return '只有可操作的完整建议可确认。';
  const effects = Array.isArray(recommendation.structuredEffects)
    ? recommendation.structuredEffects
    : recommendation.structuredEffect ? [recommendation.structuredEffect] : null;
  if (effects) {
    if (effects.length === 0 || effects.length > 4) return '建议效果数量无效。';
    if (effects.some((effect) => !isStructuredEffect(effect))) return '建议效果不符合共享 Effect 参数域。';
  } else if (recommendation.params && typeof recommendation.params === 'object' && !Array.isArray(recommendation.params)) {
    if (Object.entries(recommendation.params).some(([key, value]) => !LEGACY_PARAM_KEYS.has(key) || typeof value !== 'number' || !Number.isFinite(value))) return '建议参数包含不支持字段或非有限值。';
  } else {
    return '建议缺少结构化效果。';
  }
  if (typeof recommendation.recommendationId !== 'string' || !Array.isArray(recommendation.reasons) || !recommendation.reasons.length) return '建议缺少可追溯说明。';
  return null;
}