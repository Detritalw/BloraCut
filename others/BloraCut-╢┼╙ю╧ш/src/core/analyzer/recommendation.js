const METRIC_LIMITS = { brightness: [0, 1], saturation: [0, 1], contrast: [0, 1], temperature: [-1, 1] };
const REQUIRED_METRICS = ['brightness', 'saturation'];

export function validateMeasuredMetrics(metrics) {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) return { ok: false, complete: false, missing: [...REQUIRED_METRICS], invalid: [], limitations: ['invalid metrics contract'] };
  const missing = [];
  const invalid = [];
  for (const [key, value] of Object.entries(metrics)) {
    const range = METRIC_LIMITS[key];
    if (!range || typeof value !== 'number' || !Number.isFinite(value) || value < range[0] || value > range[1]) invalid.push(key);
  }
  for (const key of REQUIRED_METRICS) if (!(key in metrics)) missing.push(key);
  return { ok: true, complete: missing.length === 0 && invalid.length === 0, missing, invalid, limitations: ['metrics use normalized measured ranges; measured fields depend on analysis method'] };
}

export function recommendMeasuredLook(metrics) {
  const validation = validateMeasuredMetrics(metrics);
  if (!validation.complete) return { ok: true, actionable: false, recommendationId: null, params: null, reasons: ['必需指标缺失或无效，暂不生成可操作建议。'], confidence: 0, limitations: validation.limitations, validation };
  const reasons = [];
  const params = { brightness: 0, contrast: 1, saturation: 1, temperature: 0 };
  if (metrics.brightness < 0.35) { params.brightness = Math.min(0.2, 0.35 - metrics.brightness); reasons.push('画面整体偏暗，可尝试小幅提升亮度。'); }
  if (metrics.brightness > 0.75) { params.brightness = -Math.min(0.2, metrics.brightness - 0.75); reasons.push('画面整体偏亮，可尝试小幅降低亮度。'); }
  if (metrics.saturation < 0.25) { params.saturation = Math.min(1.25, 1 + 0.25 - metrics.saturation); reasons.push('色彩饱和度偏低，可尝试轻微增强。'); }
  if (Number.isFinite(metrics.contrast) && metrics.contrast > 0.75) { params.contrast = Math.max(0.8, 1 - (metrics.contrast - 0.75) * 0.5); reasons.push('对比度偏高，可尝试轻微降低。'); }
  const actionable = reasons.length > 0;
  if (reasons.length === 0) reasons.push('当前指标处于演示阈值内，暂不建议调整。');
  return { ok: true, actionable, recommendationId: actionable ? 'basic-look-adjustment' : 'no-change', params, reasons, confidence: 0.35, limitations: ['deterministic threshold demo only', 'not derived from decoding or visual understanding'] };
}
