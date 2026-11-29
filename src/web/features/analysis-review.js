// Agent demo proposals + analyze job + advisory review panel
// (module-map: Web features/analysis-review). Review-only semantics preserved.
import { $, esc } from '../lib/dom.js';

export function mountAnalysisReviewPanel({ api, getProject, setProject, mutateProject, report, openProject }) {
  let activeAnalysisJobId = null;
  let activeEvents = null;

  function closeEvents() {
    if (activeEvents) { activeEvents.close(); activeEvents = null; }
  }

  function resetAnalysisUi() {
    closeEvents();
    activeAnalysisJobId = null;
    $('#analysisResult').hidden = true;
    $('#jobStatus').textContent = '';
    $('#analysisStatus').textContent = '';
    $('#cancelAnalysis').disabled = true;
  }

  async function createProposal() {
    const activeProject = getProject();
    if (!activeProject) return report(new Error('请先创建或选择项目'));
    try {
      const { proposal } = await api(`/api/projects/${activeProject.projectId}/proposals`, { method: 'POST', body: JSON.stringify({ prompt: $('#prompt').value, baseRevision: activeProject.revision }) });
      const review = $('#proposalReview');
      review.hidden = false;
      review.innerHTML = `<div class="agent-note"><strong>${esc(proposal.summary)}</strong><div>来源：deterministic-demo · 基于 revision ${proposal.baseRevision}</div><div>${proposal.operations.map((operation) => `片段 ${esc(operation.clipId)}：${operation.sourceInSec}s–${operation.sourceOutSec}s`).join('<br>')}</div><div class="form-row"><button data-decision="accept">接受并保存新版本</button><button data-decision="reject">拒绝</button></div></div>`;
      review.querySelectorAll('[data-decision]').forEach((button) => button.addEventListener('click', async () => {
        button.disabled = true;
        await mutateProject(async (activeProject) => {
          try {
            const result = await api(`/api/projects/${activeProject.projectId}/proposals/${proposal.proposalId}/${button.dataset.decision}`, { method: 'POST', body: '{}' });
            if (result.project) setProject(result.project);
            review.innerHTML = `<div class="agent-note">提案状态：${esc(result.proposal.status)}</div>`;
            return result;
          } catch (error) {
            if (error.code === 'PROPOSAL_STALE' || error.code === 'REVISION_CONFLICT') {
              await openProject(activeProject.projectId);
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

  async function showAnalysisResult(result) {
    const activeProject = getProject();
    const panel = $('#analysisResult');
    panel.hidden = false;
    const metrics = result.metrics ?? {};
    const recommendation = result.recommendation ?? {};
    let advisory = null;
    if (result.advisoryId && activeProject) {
      try {
        const response = await api(`/api/projects/${activeProject.projectId}/advisories`);
        advisory = response.advisories.find((item) => item.advisoryId === result.advisoryId) ?? null;
      } catch {}
    }
    panel.innerHTML = `<strong>抽样指标（${result.sampleCount}/${esc(result.methodVersion)}）</strong><div>亮度代理：${Number(metrics.brightness).toFixed(3)}；饱和度代理：${Number(metrics.saturation).toFixed(3)}</div><div>样本索引：${(result.sampleFrameIndexes ?? []).join(', ')}（${esc(result.samplingTimeBasis ?? '')}）</div><div>${(recommendation.reasons ?? []).map(esc).join('<br>')}</div><ul>${(result.limitations ?? []).map((item) => `<li>${esc(item)}</li>`).join('')}</ul><div class="eyebrow">确定性 advisory；不是模型生成，也不会自动修改项目或渲染效果。</div>${advisory ? `<div id="advisoryReview"><strong>审核状态：${esc(advisory.status)} · 基于 revision ${advisory.baseRevision}</strong>${advisory.status === 'pending' || advisory.status === 'stale' ? `<div class="form-row">${advisory.status === 'pending' ? '<button data-advisory-decision="accept">确认建议（仅记录审核，不应用）</button>' : '<span>基于旧 revision，不能确认</span>'}<button data-advisory-decision="reject">拒绝建议</button></div>` : ''}</div>` : ''}`;
    panel.querySelectorAll('[data-advisory-decision]').forEach((button) => button.addEventListener('click', async () => {
      button.disabled = true;
      const currentProject = getProject();
      if (!currentProject) { report(new Error('请先选择项目')); button.disabled = false; return; }
      try {
        const response = await api(`/api/projects/${currentProject.projectId}/advisories/${advisory.advisoryId}/${button.dataset.advisoryDecision}`, { method: 'POST', body: '{}' });
        const review = panel.querySelector('#advisoryReview');
        if (review) review.innerHTML = `<strong>审核状态：${esc(response.advisory.status)}</strong><div>accepted 为仅确认建议，applied=${response.applied}；当前版本 r${response.project.revision} 未变更。</div>`;
      } catch (error) { report(error); button.disabled = false; }
    }));
  }

  async function analyzeAsset() {
    const activeProject = getProject();
    if (!activeProject) return report(new Error('请先创建或选择项目'));
    if (activeAnalysisJobId && !$('#cancelAnalysis').disabled) return report(new Error('已有分析任务进行中；请先等待完成或取消。'));
    const assetId = $('#analysisAsset').value;
    if (!assetId) return report(new Error('请选择已导入视频素材'));
    try {
      $('#analysisResult').hidden = true;
      const { job } = await api('/api/jobs', { method: 'POST', headers: { 'idempotency-key': `analyze-${assetId}-${Date.now()}` }, body: JSON.stringify({ projectId: activeProject.projectId, kind: 'analyze', assetId }) });
      activeAnalysisJobId = job.jobId;
      $('#jobStatus').textContent = `画面分析任务 · ${job.status}`;
      $('#cancelAnalysis').disabled = false;
      closeEvents();
      const events = new EventSource(`/api/jobs/${job.jobId}/events`);
      activeEvents = events;
      // Server emits typed events per transition (snapshot/running/completed/
      // failed/cancelled); listen to all of them, not just the initial snapshot.
      const handleJobEvent = (event) => {
        if (activeEvents !== events) { events.close(); return; } // stale stream after project switch
        const current = JSON.parse(event.data);
        $('#analysisStatus').textContent = `画面分析任务 · ${current.status}（事件 ${event.lastEventId}）`;
        if (current.status === 'completed' && current.result) showAnalysisResult(current.result);
        if (current.status === 'failed') $('#analysisStatus').textContent = `分析失败：${current.error ?? ''}`;
        if (current.status === 'cancelled') $('#analysisStatus').textContent = '分析已取消';
        if (['completed', 'failed', 'cancelled'].includes(current.status)) { events.close(); if (activeEvents === events) activeEvents = null; $('#cancelAnalysis').disabled = true; }
      };
      for (const type of ['snapshot', 'running', 'completed', 'failed', 'cancelled']) events.addEventListener(type, handleJobEvent);
      events.onerror = async () => {
        if (activeEvents !== events) { events.close(); return; }
        try {
          const { job: current } = await api(`/api/jobs/${job.jobId}`);
          if (current.status === 'completed' && current.result) showAnalysisResult(current.result);
          if (['completed', 'failed', 'cancelled'].includes(current.status)) { events.close(); if (activeEvents === events) activeEvents = null; $('#cancelAnalysis').disabled = true; }
        } catch (error) { report(error); }
      };
    } catch (error) { report(error); }
  }

  async function cancelAnalysis() {
    if (!activeAnalysisJobId) return;
    try {
      await api(`/api/jobs/${activeAnalysisJobId}/cancel`, { method: 'POST', body: '{}' });
      $('#jobStatus').textContent = '画面分析已取消';
      $('#cancelAnalysis').disabled = true;
      closeEvents();
    } catch (error) { report(error); }
  }

  async function runPrototype(name, input) {
    try {
      const { result } = await api(`/api/prototypes/${name}`, { method: 'POST', body: JSON.stringify({ input }) });
      $('#prototypeResult').textContent = JSON.stringify(result, null, 2);
    } catch (error) { report(error); }
  }

  $('#createProposal').addEventListener('click', createProposal);
  $('#analyzeAsset').addEventListener('click', analyzeAsset);
  $('#cancelAnalysis').addEventListener('click', cancelAnalysis);
  $('#runSpeed').addEventListener('click', () => { const clip = getProject()?.timeline.tracks.flatMap((track) => track.clips).find((item) => item.sourceOutSec !== null); if (!clip) return report(new Error('需要先有一个已裁切片段作为估算输入')); runPrototype('suggestConstantSpeed', { sourceDurationSec: clip.sourceOutSec - clip.sourceInSec, targetDurationSec: Number($('#speedTarget').value), minRate: 0.25, maxRate: 4 }); });
  $('#runLook').addEventListener('click', () => runPrototype('recommendLook', { brightness: Number($('#colorBrightness').value), saturation: 0.2, contrast: 0.7, temperature: 0 }));
  $('#runMusic').addEventListener('click', () => runPrototype('validateMusicDraft', { sourceInSec: 0, sourceOutSec: 10, timelineStartSec: 0, loop: false, volume: Number($('#musicVolume').value), fadeInSec: 1, fadeOutSec: 1, originalAudioGain: 1 }));
  $('#runKeyframe').addEventListener('click', () => runPrototype('evaluateLinearKeyframes', { args: [[{ time: 0, value: 0 }, { time: 2, value: 1 }], Number($('#keyframeTime').value)] }));

  return { resetAnalysisUi, createProposal, analyzeAsset, cancelAnalysis, showAnalysisResult, runPrototype };
}
