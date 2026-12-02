import { decodeRouteParameter } from '../http.js';

export function registerRenderResultRoutes({ projects, renderer, sendError }) {
  return async (request, response, url) => {
    const renderResultMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/result$/);
    if (renderResultMatch && request.method === 'GET') {
      const job = projects.getJob(decodeRouteParameter(renderResultMatch[1]));
      if (!job || job.kind !== 'render' || job.status !== 'completed' || !job.result?.filename) return sendError(response, 404, 'RENDER_RESULT_NOT_FOUND', '渲染结果尚不可用。');
      const opened = await renderer.openResult(job.result.filename);
      if (!opened) return sendError(response, 404, 'RENDER_RESULT_NOT_FOUND', '渲染结果文件不可用。');
      response.writeHead(200, { 'content-type': 'video/mp4', 'content-length': opened.stats.size, 'content-disposition': 'attachment; filename="bloracut-poc.mp4"', 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' });
      const stream = opened.handle.createReadStream({ autoClose: true });
      stream.on('error', () => response.destroy());
      response.once('close', () => stream.destroy());
      stream.pipe(response);
      return true;
    }

    return false;
  };
}
