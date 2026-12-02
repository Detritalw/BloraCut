// Export panel (module-map: Web features/export).
// Coordinates the render Job controller with an isolated dialog view.
import { $ } from '../lib/query.js';
import { createExportJobController } from '../export/job-controller.js';
import { createExportView } from '../export/view.js';

export function mountExportPanel({ api, getProject, report, openProject }) {
  let activeJob = false;
  const view = createExportView({ getProject });

  function renderTracks() { view.renderTracks(activeJob); }

  function finish(job) {
    activeJob = false;
    view.setBusy(false);
    view.renderProgress(job);
    if (job.status === 'completed' && job.result?.filename) view.showResult(job);
    if (job.status === 'failed') view.showError(`导出失败：${job.error ?? '未知原因'}`);
    if (job.status === 'cancelled') view.showError('导出已取消；未生成成片。');
  }

  const jobs = createExportJobController({
    api,
    onProgress: view.renderProgress,
    onFinish: finish,
    onError: (error) => { activeJob = false; view.setBusy(false); view.showError(error.message); },
  });

  function open() {
    renderTracks();
    view.clearStatus();
    view.openDialog();
  }

  function close() {
    jobs.close();
    activeJob = false;
    view.setBusy(false);
    view.resetArtifact();
    view.clearStatus();
    view.closeDialog();
  }

  async function start() {
    const project = getProject();
    if (!project) return report(new Error('请先创建或选择项目'));
    const trackId = $('#exportTrack').value;
    if (!trackId) return view.showError('请选择一个视频轨。');
    view.resetArtifact();
    view.showError('');
    view.setBusy(true);
    activeJob = true;
    $('#exportStatus').textContent = '正在提交渲染任务…';
    await jobs.start({ projectId: project.projectId, revision: project.revision, trackId, onSubmitError: async (error) => {
      activeJob = false;
      view.setBusy(false);
      if (error.code === 'REVISION_CONFLICT') {
        await openProject(project.projectId);
        view.showError('项目版本已变化，已刷新到最新版本；请重新开始导出。');
        return;
      }
      view.showError(error.message);
    } });
  }

  async function cancel() {
    if (!activeJob) return;
    await jobs.cancel();
  }

  $('#openExport').addEventListener('click', open);
  $('#closeExport').addEventListener('click', close);
  $('#startExport').addEventListener('click', start);
  $('#cancelExport').addEventListener('click', cancel);
  $('#exportDialog').addEventListener('close', () => { jobs.close(); activeJob = false; view.setBusy(false); view.resetArtifact(); });

  return { open, close, renderTracks, start, cancel };
}
