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
        if (!body || typeof body !== 'object' || Array.isArray(body) || !['probe', 'analyze', 'proxy', 'render', 'agent'].includes(body.kind) || typeof body.projectId !== 'string') {
          return sendError(response, 400, 'INVALID_JOB', '任务类型或项目 ID 无效。');
        }
        if (!projects.get(body.projectId)) return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
        const idempotencyKey = request.headers['idempotency-key'];
        if (idempotencyKey !== undefined && (typeof idempotencyKey !== 'string' || idempotencyKey.length > 128 || !/^[\w.-]+$/.test(idempotencyKey))) return sendError(response, 400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key 只能包含字母、数字、点、下划线和连字符，最多 128 字符。');
        let analysisProject = null;
        if (body.kind === 'analyze') {
          if (typeof body.assetId !== 'string' || !body.assetId.startsWith('ast_')) return sendError(response, 400, 'INVALID_ANALYSIS_INPUT', 'analyze Job 必须提供已导入视频的 assetId。');
          analysisProject = projects.get(body.projectId);
          const owned = analysisProject?.assets.find((asset) => asset.assetId === body.assetId);
          if (!owned || owned.kind !== 'video' || !owned.storageName) return sendError(response, 404, 'ASSET_NOT_FOUND', '项目内未找到可分析的视频素材。');
        }
        if (body.kind === 'render') {
          const project = projects.get(body.projectId);
          if (!project || !Number.isSafeInteger(body.revision) || project.revision !== body.revision || typeof body.trackId !== 'string') return sendError(response, 409, 'REVISION_CONFLICT', '渲染任务必须绑定当前 revision 和明确的 trackId。');
          if (!project.timeline.tracks.some((track) => track.trackId === body.trackId)) return sendError(response, 400, 'INVALID_RENDER_TRACK', '渲染轨道不存在。');
        }
        const jobInput = body.kind === 'render' ? { revision: body.revision, trackId: body.trackId } : body.kind === 'analyze' ? { assetId: body.assetId, baseRevision: analysisProject.revision, methodVersion: 'rgb24-sampled-v1' } : {};
        const job = await projects.createJob({ projectId: body.projectId, kind: body.kind, idempotencyKey, input: jobInput });
        if (idempotencyKey && JSON.stringify(job.input ?? {}) !== JSON.stringify(jobInput)) return sendError(response, 409, 'IDEMPOTENCY_KEY_CONFLICT', '该 Idempotency-Key 已用于不同任务输入。');
        if (job.kind === 'render' && (job.input?.revision !== body.revision || job.input?.trackId !== body.trackId)) return sendError(response, 409, 'IDEMPOTENCY_KEY_CONFLICT', '该 Idempotency-Key 已用于不同的渲染输入。');
        jobRunner.start(job);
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
      if (request.method === 'GET' && url.pathname === '/preview-controller.js') {
        const source = await readFile(new URL('../web/preview-controller.js', import.meta.url));
        response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' });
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
