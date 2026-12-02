import { decodeRouteParameter } from '../http.js';

export function registerJobRoutes({ projects, jobRunner, jobWorkflow, readJson, sendJson, sendError }) {
  return async (request, response, url) => {
    if (request.method === 'POST' && url.pathname === '/api/jobs') {
      const body = await readJson(request);
      const job = await jobWorkflow.submit({ body, idempotencyKey: request.headers['idempotency-key'] });
      return sendJson(response, 202, { job });
    }
    if (request.method === 'GET' && url.pathname === '/api/jobs') {
      const projectId = url.searchParams.get('projectId') ?? undefined;
      if (projectId !== undefined && !projectId) return sendError(response, 400, 'INVALID_PROJECT_ID', 'projectId 查询参数不能为空。');
      return sendJson(response, 200, { jobs: projects.listJobs(projectId) });
    }
    const jobMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)(?:\/(cancel|events))?$/);
    if (jobMatch && request.method === 'GET' && !jobMatch[2]) {
      const job = projects.getJob(decodeRouteParameter(jobMatch[1]));
      return job ? sendJson(response, 200, { job }) : sendError(response, 404, 'JOB_NOT_FOUND', '未找到该任务。');
    }
    if (jobMatch && request.method === 'POST' && jobMatch[2] === 'cancel') {
      const jobId = decodeRouteParameter(jobMatch[1]);
      const job = await projects.cancelJob(jobId);
      if (job?.status === 'cancelled') jobRunner.cancel(jobId);
      return job ? sendJson(response, 200, { job }) : sendError(response, 404, 'JOB_NOT_FOUND', '未找到该任务。');
    }
    if (jobMatch && request.method === 'GET' && jobMatch[2] === 'events') {
      const jobId = decodeRouteParameter(jobMatch[1]);
      const rawAfter = request.headers['last-event-id'] ?? url.searchParams.get('after');
      const afterSequence = rawAfter === null || rawAfter === '' ? 0 : Number(rawAfter);
      if (!Number.isSafeInteger(afterSequence) || afterSequence < 0) return sendError(response, 400, 'INVALID_EVENT_SEQUENCE', 'Last-Event-ID 必须为非负整数。');
      const events = projects.getJobEvents(jobId, afterSequence);
      if (!events) return sendError(response, 404, 'JOB_NOT_FOUND', '未找到该任务。');
      if (events.error === 'INVALID_EVENT_SEQUENCE') return sendError(response, 400, 'INVALID_EVENT_SEQUENCE', 'Last-Event-ID 必须为非负整数。');
      response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-content-type-options': 'nosniff' });
      for (const event of events) response.write(`id: ${event.sequence}\nevent: ${event.type}\ndata: ${JSON.stringify(event.job)}\n\n`);
      return response.end();
    }
    return false;
  };
}
