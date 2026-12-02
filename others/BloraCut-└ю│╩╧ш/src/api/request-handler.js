import { randomUUID } from 'node:crypto';
import { sendJson } from './http.js';

export function createRequestHandler({ routeRequest, logger, createRequestId = randomUUID, now = () => process.hrtime.bigint() }) {
  return async function handleRequest(request, response) {
    const requestId = createRequestId();
    const startedAt = now();
    const url = new URL(request.url ?? '/', 'http://localhost');
    const route = url.pathname === '/' ? 'GET /' : url.pathname.replace(/\/prj_[^/]+/g, '/:projectId').replace(/\/ast_[^/]+/g, '/:assetId').replace(/\/job_[^/]+/g, '/:jobId').replace(/\/adv_[^/]+/g, '/:advisoryId').replace(/\/prop_[^/]+/g, '/:proposalId');
    response.setHeader('x-request-id', requestId);
    response.once('finish', () => logger.info({ requestId, method: request.method, route, statusCode: response.statusCode, durationMs: Number(now() - startedAt) / 1e6 }));
    try {
      return await routeRequest(request, response, url);
    } catch (error) {
      const status = error.status ?? 500;
      logger.log(status >= 500 ? 'error' : 'warn', { event: 'request.error', requestId, code: error.code ?? (error.status ? 'INVALID_REQUEST' : 'INTERNAL_ERROR') });
      if (response.headersSent) return response.destroy();
      return sendJson(response, status, {
        error: { code: error.code ?? (error.status ? 'INVALID_REQUEST' : 'INTERNAL_ERROR'), message: error.status ? error.message : '服务暂时无法处理请求。' },
      });
    }
  };
}
