// Export panel (module-map: Web features/export).
// Drives the unified render Job: progress, cancel, failure reason and the
// completed artifact. Reads project state through injected callbacks only.
import { $, esc } from '../lib/dom.js';

export function mountExportPanel({ api, getProject, report, openProject }) {
  let activeJob = null;
  let activeEvents = null;
  let pollTimer = null;

  function stopStream() {
    if (activeEvents) { activeEvents.close(); activeEvents = null; }
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  }

  function resetArtifact() {
    const video = $('#exportVideo');
    video.pause();
    video.removeAttribute('src');
    video.load();
    $('#exportResult').hidden = true;
    $('#exportDownload').removeAttribute('href');
    $('#exportMeta').textContent = '';
  }

  function setBusy(busy) {
    $('#startExport').disabled = busy;
    $('#cancelExport').disabled = !busy;
    $('#exportTrack').disabled = busy;
  }

  function showError(message) {
    $('#exportError').textContent = message;
  }

  function videoTracks() {
    const project = getProject();
    return (project?.timeline?.tracks ?? []).filter((track) => track.kind === 'video');
  }

  function renderTracks() {
    const tracks = videoTracks();
    const previous = $('#exportTrack').value;
    $('#exportTrack').innerHTML = tracks.length
      ? tracks.map((track) => `<option value="${esc(track.trackId)}">${esc(track.name)}（${track.clips.length} 个片段）</option>`).join('')
      : '<option value="">没有视频轨</option>';
    if (tracks.some((track) => track.trackId === previous)) $('#exportTrack').value = previous;
    $('#startExport').disabled = !tracks.length || Boolean(activeJob);
    $('#exportScope').textContent = getProject()
      ? '当前 PoC 渲染器只支持一条连续、无空隙、1× 无特效的视频轨，并输出 H.264/AAC MP4；这不是已批准的正式导出管线。'
      : '请先创建或选择项目。';
  }

  function open() {
    renderTracks();
    showError('');
    if (!$('#exportDialog').open) $('#exportDialog').showModal();
  }

  function close() {
    stopStream();
    activeJob = null;
    setBusy(false);
    resetArtifact();
    showError('');
    $('#exportStatus').textContent = '';
    if ($('#exportDialog').open) $('#exportDialog').close();
  }

  function renderProgress(job) {
    const percent = Math.round((job.progress ?? 0) * 100);
    $('#exportStatus').textContent = `渲染任务 · ${job.status}${job.status === 'running' ? ` · ${percent}%` : ''}`;
  }

  function showResult(job) {
    const source = `/api/jobs/${encodeURIComponent(job.jobId)}/result`;
    $('#exportResult').hidden = false;
    $('#exportVideo').src = source;
    $('#exportVideo').load();
    const download = $('#exportDownload');
    download.href = source;
    download.setAttribute('download', `bloracut-${job.jobId}.mp4`);
    const result = job.result ?? {};
    $('#exportMeta').textContent = `${Number(result.durationSec ?? 0).toFixed(2)}s · ${Math.round((result.byteSize ?? 0) / 1024)} KiB · revision ${result.revision ?? '—'}`;
  }

  function finish(job) {
    stopStream();
    activeJob = null;
    setBusy(false);
    renderProgress(job);
    if (job.status === 'completed' && job.result?.filename) showResult(job);
    if (job.status === 'failed') showError(`导出失败：${job.error ?? '未知原因'}`);
    if (job.status === 'cancelled') showError('导出已取消；未生成成片。');
  }

  async function poll(jobId) {
    try {
      const { job } = await api(`/api/jobs/${encodeURIComponent(jobId)}`);
      if (activeJob !== jobId) return;
      renderProgress(job);
      if (['completed', 'failed', 'cancelled'].includes(job.status)) return finish(job);
      pollTimer = setTimeout(() => poll(jobId), 400);
    } catch (error) {
      if (activeJob !== jobId) return;
      stopStream();
      activeJob = null;
      setBusy(false);
      showError(error.message);
    }
  }

  async function start() {
    const project = getProject();
    if (!project) return report(new Error('请先创建或选择项目'));
    const trackId = $('#exportTrack').value;
    if (!trackId) return showError('请选择一个视频轨。');
    resetArtifact();
    showError('');
    setBusy(true);
    $('#exportStatus').textContent = '正在提交渲染任务…';
    try {
      const { job } = await api('/api/jobs', {
        method: 'POST',
        headers: { 'idempotency-key': `render-${project.projectId}-${project.revision}-${trackId}-${Date.now()}` },
        body: JSON.stringify({ projectId: project.projectId, kind: 'render', revision: project.revision, trackId }),
      });
      activeJob = job.jobId;
      renderProgress(job);
      // SSE gives immediate transitions; polling is the fallback if the
      // stream closes early or is unavailable.
      const events = new EventSource(`/api/jobs/${encodeURIComponent(job.jobId)}/events`);
      activeEvents = events;
      const onEvent = (event) => {
        if (activeEvents !== events) { events.close(); return; }
        const current = JSON.parse(event.data);
        renderProgress(current);
        if (['completed', 'failed', 'cancelled'].includes(current.status)) finish(current);
      };
      for (const type of ['snapshot', 'running', 'completed', 'failed', 'cancelled']) events.addEventListener(type, onEvent);
      events.onerror = () => { if (activeEvents === events && activeJob) { events.close(); activeEvents = null; poll(activeJob); } };
    } catch (error) {
      setBusy(false);
      activeJob = null;
      if (error.code === 'REVISION_CONFLICT') {
        await openProject(project.projectId);
        showError('项目版本已变化，已刷新到最新版本；请重新开始导出。');
        return;
      }
      showError(error.message);
    }
  }

  async function cancel() {
    if (!activeJob) return;
    try {
      const { job } = await api(`/api/jobs/${encodeURIComponent(activeJob)}/cancel`, { method: 'POST', body: '{}' });
      renderProgress(job);
      if (['completed', 'failed', 'cancelled'].includes(job.status)) finish(job);
    } catch (error) { showError(error.message); }
  }

  $('#openExport').addEventListener('click', open);
  $('#closeExport').addEventListener('click', close);
  $('#startExport').addEventListener('click', start);
  $('#cancelExport').addEventListener('click', cancel);
  $('#exportDialog').addEventListener('close', () => { stopStream(); activeJob = null; setBusy(false); resetArtifact(); });

  return { open, close, renderTracks, start, cancel };
}
