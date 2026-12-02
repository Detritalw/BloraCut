import { exceedsAssetDuration, validateTimelineOperation } from '../contracts/timeline-validation.js';
import { decodeRouteParameter } from '../http.js';

export function registerTimelineRoutes({ projects, readJson, sendJson, sendError }) {
  return async (request, response, url) => {
    const timelineMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/timeline$/);
    if (timelineMatch && request.method === 'GET') {
      const project = projects.get(decodeRouteParameter(timelineMatch[1]));
      return project ? sendJson(response, 200, { revision: project.revision, timeline: project.timeline }) : sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
    }

    const operationMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/(operations|undo|redo)$/);
    if (operationMatch && request.method === 'POST') {
      const projectId = decodeRouteParameter(operationMatch[1]);
      const body = await readJson(request);
      if (!body || typeof body !== 'object' || Array.isArray(body) || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0) return sendError(response, 400, 'INVALID_REVISION', 'baseRevision 必须是非负整数。');
      if (operationMatch[2] === 'operations') {
        const message = validateTimelineOperation(body.operation);
        if (message) return sendError(response, 400, 'INVALID_OPERATION', message);
        if (exceedsAssetDuration(body.operation, projects.get(projectId))) return sendError(response, 400, 'SOURCE_RANGE_EXCEEDED', '片段出点超出素材时长。');
      }
      const action = operationMatch[2] === 'operations'
        ? await projects.applyOperation(projectId, body.baseRevision, body.operation)
        : operationMatch[2] === 'undo'
          ? await projects.undo(projectId, body.baseRevision)
          : await projects.redo(projectId, body.baseRevision);
      if (action.error === 'NOT_FOUND') return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
      if (action.error === 'REVISION_CONFLICT') return sendError(response, 409, 'REVISION_CONFLICT', '项目版本已变化，请刷新后重试。', { currentRevision: action.project.revision });
      if (action.error) return sendError(response, 400, action.error, '操作无法应用。');
      return sendJson(response, 200, { project: action.project });
    }

    return false;
  };
}
