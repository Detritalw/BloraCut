import { $ } from '../lib/query.js';
import { esc } from '../lib/html.js';

const METRIC_ROWS = [
  ['亮度', 'brightness', 3],
  ['饱和度', 'saturation', 3],
  ['对比度', 'contrast', 3],
  ['色温偏色', 'temperature', 3],
  ['清晰度', 'sharpness', 3],
  ['噪点', 'noise', 3],
  ['场景变化', 'sceneChange', 3],
];

function formatParams(params = {}) {
  return Object.entries(params).map(([key, value]) => `${esc(key)}=${Number(value).toFixed(3)}`).join(', ');
}

export function createAnalysisResultPresenter({ advisoryReview, select = $ }) {
  return async function showAnalysisResult(result) {
    const panel = select('#analysisResult');
    panel.hidden = false;
    const metrics = result.metrics ?? {};
    const recommendation = result.recommendation ?? {};
    const advisoryMarkup = await advisoryReview.render(result);
    const sampleIndexes = (result.sampleFrameIndexes ?? []).join(', ');
    const reasons = (recommendation.reasons ?? []).map(esc).join('<br>');
    const limitations = (result.limitations ?? []).map((item) => `<li>${esc(item)}</li>`).join('');
    const metricRows = METRIC_ROWS
      .filter(([, key]) => Number.isFinite(metrics[key]))
      .map(([label, key, digits]) => `<span>${label}：${Number(metrics[key]).toFixed(digits)}</span>`)
      .join('');
    const effects = Array.isArray(recommendation.structuredEffects) ? recommendation.structuredEffects : [];
    const effectRows = effects
      .map((effect) => `<li><code>${esc(effect.type)}</code>（${formatParams(effect.params)}）</li>`)
      .join('');
    const preset = recommendation.presetId
      ? `<div><strong>建议：${esc(recommendation.presetTitle ?? '')}（${esc(recommendation.presetId)}）</strong></div>`
      : '';
    const scene = Number.isFinite(result.sceneChangeCount) ? `<div>抽样场景变化：${result.sceneChangeCount} 处</div>` : '';
    const schema = Number.isFinite(result.schemaVersion) ? ` · schema v${result.schemaVersion}` : '';
    panel.innerHTML = `<strong>抽样指标（${result.sampleCount}/${esc(result.methodVersion)}${schema}）</strong>`
      + `<div class="metric-grid">${metricRows}</div>`
      + `<div>样本索引：${sampleIndexes}（${esc(result.samplingTimeBasis ?? '')}）</div>`
      + scene
      + preset
      + (effectRows ? `<ul class="effect-list">${effectRows}</ul>` : '')
      + `<div>${reasons}</div>`
      + `<ul>${limitations}</ul>`
      + '<div class="eyebrow">确定性 advisory；不是模型生成，不会自动修改项目或渲染效果；确认仅记录审核，项目 revision 不变。</div>'
      + advisoryMarkup;
    advisoryReview.bind(panel);
  };
}