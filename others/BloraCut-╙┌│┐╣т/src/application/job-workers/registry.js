import { AnalysisError } from '../../core/analyzer/errors.js';
import { RenderError } from '../../core/renderer/errors.js';
import { runAnalysisJob } from './analyze.js';
import { runRenderJob } from './render.js';

export function createJobWorkers({ analyzer, renderer }) {
  return {
    analyze: {
      run: (context) => runAnalysisJob({ ...context, analyzer }),
      failure: (error) => error instanceof AnalysisError ? error : { code: 'JOB_FAILED', message: '任务执行失败。' },
    },
    render: {
      run: (context) => runRenderJob({ ...context, renderer }),
      cancel: (jobId) => renderer.cancel(jobId),
      failure: (error) => error instanceof RenderError ? error : { code: 'JOB_FAILED', message: '任务执行失败。' },
    },
  };
}
