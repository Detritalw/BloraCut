import { AnalysisError } from '../core/analyzer.js';
import { RenderError } from '../core/renderer.js';

export function createJobRunner({ projects, analyzer, renderer, logger }) {
  const running = new Map();

  function start(job) {
    if (!job || !['analyze', 'render'].includes(job.kind) || job.status !== 'queued' || running.has(job.jobId)) return false;
    const controller = new AbortController();
    running.set(job.jobId, controller);
    queueMicrotask(async () => {
      try {
        const transition = await projects.transitionJob(job.jobId, 'running', { progress: 0.05 });
        if (!transition || transition.error) return;
        if (job.kind === 'analyze') {
          const project = projects.get(job.projectId);
          const asset = project?.assets.find((item) => item.assetId === job.input?.assetId);
          if (!asset || asset.kind !== 'video' || !asset.storageName) throw new AnalysisError('ASSET_UNAVAILABLE', '待分析视频已不可用。', 404);
          const result = await analyzer.analyze({ asset: { ...asset, frameRate: asset.streams?.find((stream) => stream.kind === 'video')?.frameRate }, signal: controller.signal });
          if (projects.getJob(job.jobId)?.status === 'cancelled') return;
          const completed = await projects.completeAnalysisJob(job.jobId, result, job.input.baseRevision);
          if (completed?.error) logger?.warn({ event: 'job.analysis.not_completed', jobId: job.jobId, code: completed.error });
          return;
        }
        const project = projects.get(job.projectId);
        if (!project || project.revision !== job.input?.revision) throw new RenderError('REVISION_CONFLICT', '渲染基于的项目版本已改变。');
        const result = await renderer.render({ jobId: job.jobId, project, trackId: job.input.trackId, signal: controller.signal });
        if (projects.getJob(job.jobId)?.status === 'cancelled') return;
        await projects.transitionJob(job.jobId, 'completed', { progress: 1, result });
      } catch (error) {
        if (projects.getJob(job.jobId)?.status === 'cancelled') return;
        const code = error instanceof AnalysisError || error instanceof RenderError ? error.code : 'JOB_FAILED';
        const message = error instanceof AnalysisError || error instanceof RenderError ? error.message : '任务执行失败。';
        const failed = await projects.transitionJob(job.jobId, 'failed', { error: `${code}: ${message}` });
        if (failed?.error) logger?.warn({ event: 'job.failure.transition_rejected', jobId: job.jobId, code: failed.error });
      } finally { running.delete(job.jobId); }
    });
    return true;
  }

  function cancel(jobId) {
    const controller = running.get(jobId);
    if (!controller) return false;
    controller.abort();
    renderer.cancel(jobId);
    return true;
  }

  function close() {
    for (const [jobId, controller] of running) {
      controller.abort();
      renderer.cancel(jobId);
    }
  }

  return { start, cancel, close, runningCount: () => running.size };
}
