import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createProjectStore } from '../core/projects.js';
import { createMediaService, supportedMediaTypes } from '../core/media.js';
import { sendJson, sendError, readJson } from './http.js';
import { registerPrototypeRoute } from './routes/prototypes.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerReviewRoutes } from './routes/reviews.js';
import { registerAssetRoutes } from './routes/assets.js';
import { registerJobReadRoutes } from './routes/jobs.js';
import { createJobRunner } from '../application/job-runner.js';
import { createJobWorkflow } from '../application/job-workflow.js';
import { createAnalyzer } from '../core/analyzer.js';
import path from 'node:path';
import { createRenderer } from '../core/renderer.js';
import { randomUUID } from 'node:crypto';
import { createLogger } from '../core/logger.js';
import { spawn } from 'node:child_process';

const executableChecks = new Map();
function executableAvailable(command) {
  if (executableChecks.has(command)) return executableChecks.get(command);
  const promise = new Promise((resolve) => {
    const child = spawn(command, ['-version'], { shell: false, stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true });
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(false); }, 1000);
    child.once('error', () => { clearTimeout(timer); resolve(false); });
    child.once('close', (code) => { clearTimeout(timer); resolve(code === 0); });
  });
  executableChecks.set(command, promise);
  return promise;
}

const webRoot = new URL('../web/', import.meta.url);
const indexPath = fileURLToPath(new URL('index.html', webRoot));

export function createApp({ projects = createProjectStore(), media = createMediaService(), renderer = createRenderer(), analyzer = createAnalyzer(), logger = createLogger({ level: 'error' }) } = {}) {
  const jobRunner = createJobRunner({ projects, analyzer, renderer, logger });
  const jobWorkflow = createJobWorkflow({ projects, jobRunner });
  const prototypeRoute = registerPrototypeRoute({ readJson, sendJson, sendError });
  const projectRoute = registerProjectRoutes({ projects, readJson, sendJson, sendError });
  const reviewRoute = registerReviewRoutes({ projects, readJson, sendJson, sendError });
  const assetRoute = registerAssetRoutes({ projects, media, renderer, readJson, sendJson, sendError });
  const jobReadRoute = registerJobReadRoutes({ projects, jobRunner, sendJson, sendError });
  const server = createServer(async (request, response) => {
    const requestId = randomUUID();
    const startedAt = process.hrtime.bigint();
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
    const route = pathname === '/' ? 'GET /' : pathname.replace(/\/prj_[^/]+/g, '/:projectId').replace(/\/ast_[^/]+/g, '/:assetId').replace(/\/job_[^/]+/g, '/:jobId').replace(/\/adv_[^/]+/g, '/:advisoryId').replace(/\/prop_[^/]+/g, '/:proposalId');
    const url = new URL(request.url ?? '/', 'http://localhost');
    response.setHeader('x-request-id', requestId);
    response.once('finish', () => logger.info({ requestId, method: request.method, route, statusCode: response.statusCode, durationMs: Number(process.hrtime.bigint() - startedAt) / 1e6 }));
    try {
      const prototypeHandled = await prototypeRoute(request, response, url);
      if (prototypeHandled !== false) return prototypeHandled;
      if (request.method === 'GET' && url.pathname === '/api/health') {
        const checks = { store: true, ffmpeg: await executableAvailable(process.env.FFMPEG_PATH ?? 'ffmpeg'), ffprobe: await executableAvailable(process.env.FFPROBE_PATH ?? 'ffprobe') };
        const healthy = Object.values(checks).every(Boolean);
        return sendJson(response, healthy ? 200 : 503, { status: healthy ? 'ok' : 'degraded', checks });
      }
      const jobReadHandled = await jobReadRoute(request, response, url);
      if (jobReadHandled !== false) return jobReadHandled;
      if (request.method === 'POST' && url.pathname === '/api/jobs') {
        const body = await readJson(request);
        const job = await jobWorkflow.submit({ body, idempotencyKey: request.headers['idempotency-key'] });
        return sendJson(response, 202, { job });
      }
      const assetHandled = await assetRoute(request, response, url);
      if (assetHandled !== false) return assetHandled;
      const reviewHandled = await reviewRoute(request, response, url);
      if (reviewHandled !== false) return reviewHandled;
      const projectHandled = await projectRoute(request, response, url);
      if (projectHandled !== false) return projectHandled;
      if (request.method === 'GET' && url.pathname === '/') {
        const html = await readFile(indexPath);
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff' });
        return response.end(html);
      }
      if (request.method === 'GET' && /^\/(?:preview-controller\.js|app\.js|styles\.css|(?:lib|features)\/[a-z-]+\.(?:js|css))$/.test(url.pathname)) {
        const relative = url.pathname.slice(1);
        const assetPath = fileURLToPath(new URL(relative, webRoot));
        if (!assetPath.startsWith(fileURLToPath(webRoot))) return sendJson(response, 404, { error: { code: 'NOT_FOUND', message: '未找到请求的资源。' } });
        let source;
        try { source = await readFile(assetPath); }
        catch { return sendJson(response, 404, { error: { code: 'NOT_FOUND', message: '未找到请求的资源。' } }); }
        const contentType = relative.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8';
        response.writeHead(200, { 'content-type': contentType, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' });
        return response.end(source);
      }
      return sendJson(response, 404, { error: { code: 'NOT_FOUND', message: '未找到请求的资源。' } });
    } catch (error) {
      const status = error.status ?? 500;
      logger.log(status >= 500 ? 'error' : 'warn', { event: 'request.error', requestId, code: error.code ?? (error.status ? 'INVALID_REQUEST' : 'INTERNAL_ERROR') });
      if (response.headersSent) return response.destroy();
      return sendJson(response, status, {
        error: { code: error.code ?? (error.status ? 'INVALID_REQUEST' : 'INTERNAL_ERROR'), message: error.status ? error.message : '服务暂时无法处理请求。' },
      });
    }
  });
  server.store = projects;
  server.media = media;
  server.jobRunner = jobRunner;
  server.once('close', () => jobRunner.close());
  return server;
}
