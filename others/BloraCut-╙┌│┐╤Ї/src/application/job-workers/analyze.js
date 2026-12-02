import { AnalysisError } from '../../core/analyzer/errors.js';

export async function runAnalysisJob({ job, projects, analyzer, signal, logger }) {
  const project = projects.get(job.projectId);
  const asset = project?.assets.find((item) => item.assetId === job.input?.assetId);
  if (!asset || asset.kind !== 'video' || !asset.storageName) throw new AnalysisError('ASSET_UNAVAILABLE', '待分析视频已不可用。', 404);
  const result = await analyzer.analyze({
    asset: { ...asset, frameRate: asset.streams?.find((stream) => stream.kind === 'video')?.frameRate },
    signal,
  });
  if (projects.getJob(job.jobId)?.status === 'cancelled') return;
  const completed = await projects.completeAnalysisJob(job.jobId, result, job.input.baseRevision);
  if (completed?.error) {
    logger?.warn({ event: 'job.analysis.not_completed', jobId: job.jobId, code: completed.error });
    throw analysisCompletionError(completed.error);
  }
}

function analysisCompletionError(code) {
  if (code === 'ANALYSIS_PROJECT_CHANGED') return new AnalysisError(code, '项目在分析期间已变化，请重新提交分析。', 409);
  if (code === 'JOB_CANCELLED') return new AnalysisError(code, '媒体分析任务已取消。', 409);
  return new AnalysisError(code, '无法保存媒体分析结果。', 409);
}
