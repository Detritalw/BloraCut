// Agent demo proposals + analyze job + advisory review panel
// (module-map: Web features/analysis-review). Review-only semantics preserved.
import { $ } from '../lib/query.js';
import { createAnalysisJobController } from '../analysis/job-controller.js';
import { createAnalysisResultPresenter } from '../analysis/result-presenter.js';
import { createAdvisoryReviewController } from '../review/advisory-controller.js';

export function mountAnalysisReviewPanel({ api, getProject, report }) {
  const advisoryReview = createAdvisoryReviewController({ api, getProject, report });
  const showAnalysisResult = createAnalysisResultPresenter({ advisoryReview });
  const jobs = createAnalysisJobController({
    api,
    onStatus: (job, eventId) => {
      $('#analysisStatus').textContent = `画面分析任务 · ${job.status}${eventId ? `（事件 ${eventId}）` : ''}`;
      if (job.status === 'failed') $('#analysisStatus').textContent = `分析失败：${job.error ?? ''}`;
      if (job.status === 'cancelled') $('#analysisStatus').textContent = '分析已取消';
      if (['completed', 'failed', 'cancelled'].includes(job.status)) $('#cancelAnalysis').disabled = true;
    },
    onResult: showAnalysisResult,
    onError: report,
  });

  function resetAnalysisUi() {
    jobs.reset();
    $('#analysisResult').hidden = true;
    $('#jobStatus').textContent = '';
    $('#analysisStatus').textContent = '';
    $('#cancelAnalysis').disabled = true;
  }

  async function analyzeAsset() {
    const activeProject = getProject();
    if (!activeProject) return report(new Error('请先创建或选择项目'));
    if (jobs.activeJobId()) return report(new Error('已有分析任务进行中；请先等待完成或取消。'));
    const assetId = $('#analysisAsset').value;
    if (!assetId) return report(new Error('请选择已导入视频素材'));
    $('#analysisResult').hidden = true;
    $('#cancelAnalysis').disabled = false;
    $('#jobStatus').textContent = '正在提交画面分析任务…';
    const job = await jobs.start({ projectId: activeProject.projectId, assetId });
    if (job) $('#jobStatus').textContent = `画面分析任务 · ${job.status}`;
  }

  async function cancelAnalysis() {
    if (!jobs.activeJobId()) return;
    const job = await jobs.cancel();
    if (job?.status === 'cancelled') $('#jobStatus').textContent = '画面分析已取消';
  }

  $('#analyzeAsset').addEventListener('click', analyzeAsset);
  $('#cancelAnalysis').addEventListener('click', cancelAnalysis);

  return { resetAnalysisUi, analyzeAsset, cancelAnalysis, showAnalysisResult };
}
