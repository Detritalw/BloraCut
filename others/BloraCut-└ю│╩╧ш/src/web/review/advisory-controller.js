import { $ } from '../lib/query.js';
import { esc } from '../lib/html.js';

export function createAdvisoryReviewController({ api, getProject, report }) {
  async function render(result) {
    const project = getProject();
    if (!result.advisoryId || !project) return '';
    try {
      const response = await api(`/api/projects/${encodeURIComponent(project.projectId)}/advisories`);
      const advisory = response.advisories.find((item) => item.advisoryId === result.advisoryId);
      if (!advisory) return '';
      return markup(advisory);
    } catch { return ''; }
  }

  function bind(container) {
    container.querySelectorAll('[data-advisory-decision]').forEach((button) => button.addEventListener('click', async () => {
      button.disabled = true;
      const project = getProject();
      if (!project) { report(new Error('请先选择项目')); button.disabled = false; return; }
      try {
        const advisoryId = button.dataset.advisoryId;
        const response = await api(`/api/projects/${encodeURIComponent(project.projectId)}/advisories/${encodeURIComponent(advisoryId)}/${button.dataset.advisoryDecision}`, { method: 'POST', body: '{}' });
        const review = [...container.querySelectorAll('[data-advisory-review]')].find((item) => item.dataset.advisoryReview === advisoryId);
        if (review) review.innerHTML = `<strong>审核状态：${esc(response.advisory.status)}</strong><div>accepted 为仅确认建议，applied=${response.applied}；当前版本 r${response.project.revision} 未变更。</div>`;
      } catch (error) { report(error); button.disabled = false; }
    }));
  }

  function markup(advisory) {
    const reviewActions = advisory.status === 'pending' || advisory.status === 'stale'
      ? renderReviewActions(advisory)
      : '';
    const recommendation = advisory.recommendation ?? {};
    const effects = Array.isArray(recommendation.structuredEffects) ? recommendation.structuredEffects : [];
    const summary = recommendation.presetId
      ? `<div>建议：${esc(recommendation.presetTitle ?? '')}（${esc(recommendation.presetId)}）；效果 ${effects.length} 个</div>`
      : '';
    return `<div data-advisory-review="${esc(advisory.advisoryId)}"><strong>审核状态：${esc(advisory.status)} · 基于 revision ${advisory.baseRevision}</strong>${summary}${reviewActions}</div>`;
  }

  function renderReviewActions(advisory) {
    const accept = advisory.status === 'pending'
      ? `<button data-advisory-id="${esc(advisory.advisoryId)}" data-advisory-decision="accept">确认建议（仅记录审核，不应用）</button>`
      : '<span>基于旧 revision，不能确认</span>';
    const reject = `<button data-advisory-id="${esc(advisory.advisoryId)}" data-advisory-decision="reject">拒绝建议</button>`;
    return `<div class="form-row">${accept}${reject}</div>`;
  }

  return { render, bind };
}
