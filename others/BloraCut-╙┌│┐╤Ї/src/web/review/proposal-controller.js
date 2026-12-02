import { $ } from '../lib/query.js';
import { esc } from '../lib/html.js';

export function createProposalReviewController({ api, getProject, setProject, mutateProject, report, openProject, select = $ }) {
  async function createProposal() {
    const activeProject = getProject();
    if (!activeProject) return report(new Error('请先创建或选择项目'));
    try {
      const { proposal } = await api(`/api/projects/${activeProject.projectId}/proposals`, { method: 'POST', body: JSON.stringify({ prompt: select('#prompt').value, baseRevision: activeProject.revision }) });
      const review = select('#proposalReview');
      review.hidden = false;
      review.innerHTML = `<div class="agent-note"><strong>${esc(proposal.summary)}</strong><div>来源：deterministic-demo · 基于 revision ${proposal.baseRevision}</div><div>${proposal.operations.map((operation) => `片段 ${esc(operation.clipId)}：${operation.sourceInSec}s–${operation.sourceOutSec}s`).join('<br>')}</div><div class="form-row"><button data-decision="accept">接受并保存新版本</button><button data-decision="reject">拒绝</button></div></div>`;
      review.querySelectorAll('[data-decision]').forEach((button) => button.addEventListener('click', async () => {
        button.disabled = true;
        await mutateProject(async (currentProject) => {
          try {
            const result = await api(`/api/projects/${currentProject.projectId}/proposals/${proposal.proposalId}/${button.dataset.decision}`, { method: 'POST', body: '{}' });
            if (result.project) setProject(result.project);
            review.innerHTML = `<div class="agent-note">提案状态：${esc(result.proposal.status)}</div>`;
            return result;
          } catch (error) {
            if (error.code === 'PROPOSAL_STALE' || error.code === 'REVISION_CONFLICT') {
              await openProject(currentProject.projectId);
              review.innerHTML = '<div class="agent-note">项目版本已变化，此提案未应用任何操作；已刷新到最新版本。</div>';
              return null;
            }
            button.disabled = false;
            throw error;
          }
        });
      }));
    } catch (error) { report(error); }
  }

  select('#createProposal').addEventListener('click', createProposal);
  return { createProposal };
}
