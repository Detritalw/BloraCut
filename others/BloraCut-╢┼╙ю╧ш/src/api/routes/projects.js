import { decodeRouteParameter } from '../http.js';

export function registerProjectRoutes({ projects, readJson, sendJson }) {
  return async (request, response, url) => {
    if (request.method === 'GET' && url.pathname === '/api/projects') return sendJson(response, 200, { projects: projects.list() });

    if (request.method === 'POST' && url.pathname === '/api/projects') {
      const body = await readJson(request);
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 100) {
        return sendJson(response, 400, { error: { code: 'INVALID_PROJECT_NAME', message: '项目名称须为 1 至 100 个字符。' } });
      }
      return sendJson(response, 201, { project: await projects.create({ name: body.name }) });
    }

    const projectMatch = url.pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (request.method === 'GET' && projectMatch) {
      const project = projects.get(decodeRouteParameter(projectMatch[1]));
      if (!project) return sendJson(response, 404, { error: { code: 'PROJECT_NOT_FOUND', message: '未找到该项目。' } });
      return sendJson(response, 200, { project });
    }
    return false;
  };
}
