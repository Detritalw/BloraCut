import { $ } from '../lib/query.js';
import { esc } from '../lib/html.js';

export function createExportView({ getProject }) {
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

  function renderTracks(activeJob) {
    const project = getProject();
    const tracks = (project?.timeline?.tracks ?? []).filter((track) => track.kind === 'video');
    const previous = $('#exportTrack').value;
    $('#exportTrack').innerHTML = tracks.length
      ? tracks.map((track) => `<option value="${esc(track.trackId)}">${esc(track.name)}（${track.clips.length} 个片段）</option>`).join('')
      : '<option value="">没有视频轨</option>';
    if (tracks.some((track) => track.trackId === previous)) $('#exportTrack').value = previous;
    $('#startExport').disabled = !tracks.length || activeJob;
    $('#exportScope').textContent = project
      ? '当前 PoC 渲染器只支持一条连续、无空隙、1× 无特效的视频轨，并输出 H.264/AAC MP4；这不是已批准的正式导出管线。'
      : '请先创建或选择项目。';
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

  function openDialog() {
    if (!$('#exportDialog').open) $('#exportDialog').showModal();
  }

  function closeDialog() {
    if ($('#exportDialog').open) $('#exportDialog').close();
  }

  function clearStatus() {
    $('#exportStatus').textContent = '';
    showError('');
  }

  return { resetArtifact, setBusy, showError, renderTracks, renderProgress, showResult, openDialog, closeDialog, clearStatus };
}
