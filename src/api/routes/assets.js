import path from 'node:path';
import { supportedMediaTypes } from '../../core/media.js';

export function registerAssetRoutes({ projects, media, renderer, readJson, sendJson, sendError }) {
  return async (request, response, url) => {
    const uploadMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets\/upload$/);
    if (uploadMatch && request.method === 'POST') {
      if (!(request.headers['content-type'] ?? '').toLowerCase().startsWith('application/octet-stream')) return sendError(response, 415, 'UNSUPPORTED_CONTENT_TYPE', '上传须使用 application/octet-stream。');
      const projectId = decodeURIComponent(uploadMatch[1]);
      if (!projects.get(projectId)) return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
      let filename;
      try { filename = decodeURIComponent(request.headers['x-file-name'] ?? ''); } catch { return sendError(response, 400, 'INVALID_FILENAME', '文件名编码无效。'); }
      if (!filename || !supportedMediaTypes.has(path.extname(filename).toLowerCase())) return sendError(response, 415, 'UNSUPPORTED_MEDIA', '仅支持 MP4/MOV/WebM/MKV 视频或 MP3/WAV/M4A/OGG 音频。');
      const mediaRecord = await media.importStream({ request, filename });
      try {
        const asset = await projects.addImportedAsset(projectId, mediaRecord);
        if (!asset) { await media.removeAsset(mediaRecord.storageName); return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。'); }
        return sendJson(response, 201, { asset: { ...asset, mediaUrl: `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(asset.assetId)}/media` } });
      } catch (error) { await media.removeAsset(mediaRecord.storageName); throw error; }
    }

    const renderResultMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/result$/);
    if (renderResultMatch && request.method === 'GET') {
      const job = projects.getJob(decodeURIComponent(renderResultMatch[1]));
      if (!job || job.kind !== 'render' || job.status !== 'completed' || !job.result?.filename) return sendError(response, 404, 'RENDER_RESULT_NOT_FOUND', '渲染结果尚不可用。');
      const baseOutput = path.resolve(renderer.outputRoot ?? process.env.BLORACUT_RENDER_DIR ?? path.resolve('data/renders'));
      const absoluteOutput = path.resolve(baseOutput, job.result.filename);
      if (path.dirname(absoluteOutput) !== baseOutput) return sendError(response, 404, 'RENDER_RESULT_NOT_FOUND', '渲染结果引用无效。');
      const { open } = await import('node:fs/promises');
      const handle = await open(absoluteOutput, 'r').catch(() => null);
      if (!handle) return sendError(response, 404, 'RENDER_RESULT_NOT_FOUND', '渲染结果文件不可用。');
      const info = await handle.stat();
      response.writeHead(200, { 'content-type': 'video/mp4', 'content-length': info.size, 'content-disposition': 'attachment; filename="bloracut-poc.mp4"', 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' });
      const stream = handle.createReadStream({ autoClose: true });
      stream.on('error', () => response.destroy());
      response.once('close', () => stream.destroy());
      stream.pipe(response);
      return true;
    }

    const mediaMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets\/([^/]+)\/media$/);
    if (mediaMatch && ['GET', 'HEAD'].includes(request.method)) {
      const project = projects.get(decodeURIComponent(mediaMatch[1]));
      if (!project) return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
      const asset = project.assets.find((item) => item.assetId === decodeURIComponent(mediaMatch[2]));
      if (!asset?.storageName) return sendError(response, 404, 'ASSET_NOT_FOUND', '未找到可播放的素材。');
      let opened;
      try { opened = await media.openAsset(asset.storageName); }
      catch (error) { return sendError(response, error.status ?? 404, error.code ?? 'ASSET_UNAVAILABLE', '素材文件不可用。'); }
      const size = opened.stats.size;
      const rangeHeader = request.headers.range;
      let start = 0;
      let end = size - 1;
      let status = 200;
      if (rangeHeader) {
        // RFC 9110: a syntactically invalid or multi-range Range header is
        // ignored (serve 200); only a valid unsatisfiable single range gets 416.
        const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
        if (match && (match[1] || match[2])) {
          if (!match[1]) {
            const suffix = Number(match[2]);
            if (suffix === 0) { await opened.handle.close(); response.writeHead(416, { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' }); return response.end(); }
            start = Math.max(0, size - suffix);
          } else {
            start = Number(match[1]);
            end = match[2] ? Number(match[2]) : size - 1;
            if (!Number.isSafeInteger(start) || (match[2] && !Number.isSafeInteger(end))) { await opened.handle.close(); response.writeHead(416, { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' }); return response.end(); }
          }
          if (start >= size || end < start) { await opened.handle.close(); response.writeHead(416, { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' }); return response.end(); }
          end = Math.min(end, size - 1); status = 206;
        }
      }
      const mime = asset.mimeType ?? 'application/octet-stream';
      response.writeHead(status, { 'content-type': mime, 'content-length': end - start + 1, 'accept-ranges': 'bytes', ...(status === 206 ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}), 'content-disposition': 'inline', 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' });
      if (request.method === 'HEAD') { await opened.handle.close(); return response.end(); }
      const stream = opened.handle.createReadStream({ start, end, autoClose: true });
      stream.on('error', () => { if (!response.headersSent) sendError(response, 404, 'ASSET_FILE_NOT_FOUND', '素材文件不可用。'); else response.destroy(); });
      response.once('close', () => stream.destroy());
      stream.pipe(response);
      return true;
    }

    const assetDeleteMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets\/([^/]+)$/);
    if (assetDeleteMatch && request.method === 'DELETE') {
      const projectId = decodeURIComponent(assetDeleteMatch[1]);
      const assetId = decodeURIComponent(assetDeleteMatch[2]);
      const removed = await projects.removeAsset(projectId, assetId);
      if (!removed) return sendError(response, 404, 'ASSET_NOT_FOUND', '未找到该素材。');
      if (removed.error === 'ASSET_IN_USE') return sendError(response, 409, 'ASSET_IN_USE', '素材仍被时间线片段引用，不能删除。');
      if (removed.asset.storageName) await media.removeAsset(removed.asset.storageName);
      return sendJson(response, 200, { assetId, deleted: true });
    }

    const assetMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets$/);
    if (assetMatch && request.method === 'GET') {
      const project = projects.get(decodeURIComponent(assetMatch[1]));
      return project ? sendJson(response, 200, { assets: project.assets }) : sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
    }
    if (assetMatch && request.method === 'POST') {
      const body = await readJson(request);
      if (!body || typeof body !== 'object' || Array.isArray(body) || !['video', 'audio', 'image', 'other'].includes(body.kind) || typeof body.displayName !== 'string' || !body.displayName.trim() || body.displayName.length > 200 || (body.durationSec !== undefined && (!Number.isFinite(body.durationSec) || body.durationSec <= 0))) return sendError(response, 400, 'INVALID_ASSET', '素材元数据无效。');
      const asset = await projects.addAsset(decodeURIComponent(assetMatch[1]), body);
      return asset ? sendJson(response, 201, { asset }) : sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
    }
    return false;
  };
}

