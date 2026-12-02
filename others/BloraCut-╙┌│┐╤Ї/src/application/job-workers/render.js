import { RenderError } from '../../core/renderer/errors.js';

export async function runRenderJob({ job, projects, renderer, signal }) {
  const project = projects.get(job.projectId);
  if (!project || project.revision !== job.input?.revision) throw new RenderError('REVISION_CONFLICT', '渲染基于的项目版本已改变。');
  const result = await renderer.render({ jobId: job.jobId, project, trackId: job.input.trackId, signal });
  if (projects.getJob(job.jobId)?.status === 'cancelled') return;
  await projects.transitionJob(job.jobId, 'completed', { progress: 1, result });
}
