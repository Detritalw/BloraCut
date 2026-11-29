function validateOperation(body) {
  if (!body || typeof body !== 'object' || typeof body.op !== 'string') return '操作格式无效。';
  if (body.op === 'track.add' && ['video', 'audio'].includes(body.kind)) return null;
  if (body.op === 'clip.add' && typeof body.trackId === 'string' && typeof body.assetId === 'string'
    && Number.isFinite(body.sourceInSec ?? 0) && (body.sourceOutSec == null || Number.isFinite(body.sourceOutSec))
    && Number.isFinite(body.timelineStartSec ?? 0) && (body.sourceInSec ?? 0) >= 0
    && (body.sourceOutSec == null || body.sourceOutSec > (body.sourceInSec ?? 0)) && (body.timelineStartSec ?? 0) >= 0) return null;
  if (body.op === 'clip.remove' && typeof body.clipId === 'string') return null;
  if (body.op === 'clip.move' && typeof body.clipId === 'string' && Number.isFinite(body.timelineStartSec) && body.timelineStartSec >= 0) return null;
  return '操作不在允许范围内或参数无效。';
}

export function registerProjectRoutes({ projects, readJson, sendJson, sendError }) {
  return async (request, response, url) => {
    if (request.method === 'GET' && url.pathname === '/api/projects') return sendJson(response, 200, { projects: projects.list() });

    if (request.method === 'POST' && url.pathname === '/api/projects') {
      const body = await readJson(request);
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 100) {
        return sendJson(response, 400, { error: { code: 'INVALID_PROJECT_NAME', message: '项目名称须为 1 至 100 个字符。' } });
      }
      return sendJson(response, 201, { project: await projects.create({ name: body.name }) });
    }

    const timelineMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/timeline$/);
    if (timelineMatch && request.method === 'GET') {
      const project = projects.get(decodeURIComponent(timelineMatch[1]));
      return project ? sendJson(response, 200, { revision: project.revision, timeline: project.timeline }) : sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
    }

    const operationMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/(operations|undo|redo)$/);
    if (operationMatch && request.method === 'POST') {
      const body = await readJson(request);
      if (!body || typeof body !== 'object' || Array.isArray(body) || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0) return sendError(response, 400, 'INVALID_REVISION', 'baseRevision 必须是非负整数。');
      if (operationMatch[2] === 'operations') {
        const message = validateOperation(body.operation);
        if (message) return sendError(response, 400, 'INVALID_OPERATION', message);
        if (body.operation.op === 'clip.add') {
          const project = projects.get(decodeURIComponent(operationMatch[1]));
          const asset = project?.assets.find((item) => item.assetId === body.operation.assetId);
          if (asset?.durationSec !== undefined && body.operation.sourceOutSec !== undefined && body.operation.sourceOutSec > asset.durationSec) return sendError(response, 400, 'SOURCE_RANGE_EXCEEDED', '片段出点超出素材时长。');
        }
      }
      const action = operationMatch[2] === 'operations'
        ? await projects.applyOperation(decodeURIComponent(operationMatch[1]), body.baseRevision, body.operation)
        : operationMatch[2] === 'undo'
          ? await projects.undo(decodeURIComponent(operationMatch[1]), body.baseRevision)
          : await projects.redo(decodeURIComponent(operationMatch[1]), body.baseRevision);
      if (action.error === 'NOT_FOUND') return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
      if (action.error === 'REVISION_CONFLICT') return sendError(response, 409, 'REVISION_CONFLICT', '项目版本已变化，请刷新后重试。', { currentRevision: action.project.revision });
      if (action.error) return sendError(response, 400, action.error, '操作无法应用。');
      return sendJson(response, 200, { project: action.project });
    }

    const projectMatch = url.pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (request.method === 'GET' && projectMatch) {
      const project = projects.get(decodeURIComponent(projectMatch[1]));
      if (!project) return sendJson(response, 404, { error: { code: 'PROJECT_NOT_FOUND', message: '未找到该项目。' } });
      return sendJson(response, 200, { project });
    }
    return false;
  };
}
