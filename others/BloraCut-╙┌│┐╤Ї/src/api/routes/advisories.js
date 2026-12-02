import { decodeRouteParameter } from '../http.js';

export function registerAdvisoryRoutes({ projects, sendJson, sendError }) {
  return async (request, response, url) => {
    const advisoryMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/advisories(?:\/([^/]+)\/(accept|reject))?$/);
    if (advisoryMatch && request.method === 'GET' && !advisoryMatch[2]) {
      const records = projects.listAdvisories(decodeRouteParameter(advisoryMatch[1]));
      return records ? sendJson(response, 200, { advisories: records }) : sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
    }
    if (advisoryMatch && request.method === 'POST' && advisoryMatch[2]) {
      const decision = advisoryMatch[3];
      const result = await projects.decideAdvisory(decodeRouteParameter(advisoryMatch[1]), decodeRouteParameter(advisoryMatch[2]), decision, (advisory) => {
        if (advisory.kind !== 'color-recommendation' || advisory.methodVersion !== 'rgb24-sampled-v1' || advisory.status !== 'pending') return '建议类型、版本或状态无效。';
        const recommendation = advisory.recommendation;
        if (!recommendation?.actionable || !recommendation.params || typeof recommendation.params !== 'object') return '只有可操作的完整建议可确认。';
        const allowedKeys = new Set(['brightness', 'contrast', 'saturation', 'temperature']);
        if (Object.entries(recommendation.params).some(([key, value]) => !allowedKeys.has(key) || typeof value !== 'number' || !Number.isFinite(value))) return '建议参数包含不支持字段或非有限值。';
        if (typeof recommendation.recommendationId !== 'string' || !Array.isArray(recommendation.reasons) || !recommendation.reasons.length) return '建议缺少可追溯说明。';
        return null;
      });
      if (result.error === 'PROJECT_NOT_FOUND' || result.error === 'ADVISORY_NOT_FOUND') return sendError(response, 404, result.error, result.error === 'PROJECT_NOT_FOUND' ? '未找到该项目。' : '未找到该建议。');
      if (result.stale) return sendJson(response, 409, { error: { code: 'ADVISORY_STALE', message: '项目版本已变化；此建议不能确认。' }, advisory: result.advisory });
      if (result.error) return sendError(response, 409, result.error, '建议无法处理。', result.details);
      return sendJson(response, 200, { advisory: result.advisory, decisionMeaning: decision === 'accept' ? 'accepted-for-review-only' : 'rejected', applied: false, project: { projectId: result.project.projectId, revision: result.project.revision } });
    }
    const advisoryMatchCreate = url.pathname.match(/^\/api\/projects\/([^/]+)\/advisories$/);
    if (advisoryMatchCreate && request.method === 'POST') return sendError(response, 405, 'ADVISORIES_FROM_ANALYSIS_ONLY', '建议记录只能由完成的媒体分析 Job 创建。');

    return false;
  };
}
