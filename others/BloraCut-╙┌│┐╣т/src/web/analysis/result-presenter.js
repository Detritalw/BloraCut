import { $ } from '../lib/query.js';
import { esc } from '../lib/html.js';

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
    panel.innerHTML = `<strong>抽样指标（${result.sampleCount}/${esc(result.methodVersion)}）</strong><div>亮度代理：${Number(metrics.brightness).toFixed(3)}；饱和度代理：${Number(metrics.saturation).toFixed(3)}</div><div>样本索引：${sampleIndexes}（${esc(result.samplingTimeBasis ?? '')}）</div><div>${reasons}</div><ul>${limitations}</ul><div class="eyebrow">确定性 advisory；不是模型生成，也不会自动修改项目或渲染效果。</div>${advisoryMarkup}`;
    advisoryReview.bind(panel);
  };
}
