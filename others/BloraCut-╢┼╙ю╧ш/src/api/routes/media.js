import { decodeRouteParameter } from '../http.js';

export function registerMediaRoutes({ projects, media, sendError }) {
  return async (request, response, url) => {
    const mediaMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets\/([^/]+)\/media$/);
    if (mediaMatch && ['GET', 'HEAD'].includes(request.method)) {
      const project = projects.get(decodeRouteParameter(mediaMatch[1]));
      if (!project) return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
      const asset = project.assets.find((item) => item.assetId === decodeRouteParameter(mediaMatch[2]));
      if (!asset?.storageName) return sendError(response, 404, 'ASSET_NOT_FOUND', '未找到可播放的素材。');
      let opened;
      try { opened = await media.openAsset(asset.storageName); }
      catch (error) { return sendError(response, error.status ?? 404, error.code ?? 'ASSET_UNAVAILABLE', '素材文件不可用。'); }
      let streamOwnsHandle = false;
      try {
        const size = opened.stats.size;
        const rangeHeader = request.headers.range;
        let start = 0;
        let end = size - 1;
        let status = 200;
        if (rangeHeader) {
          const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
          if (match && (match[1] || match[2])) {
            if (!match[1]) {
              const suffix = Number(match[2]);
              if (!Number.isSafeInteger(suffix) || suffix === 0) return sendRangeNotSatisfiable(response, size);
              start = Math.max(0, size - suffix);
            } else {
              start = Number(match[1]);
              end = match[2] ? Number(match[2]) : size - 1;
              if (!Number.isSafeInteger(start) || (match[2] && !Number.isSafeInteger(end))) return sendRangeNotSatisfiable(response, size);
            }
            if (start >= size || end < start) return sendRangeNotSatisfiable(response, size);
            end = Math.min(end, size - 1); status = 206;
          }
        }
        const mime = asset.mimeType ?? 'application/octet-stream';
        response.writeHead(status, { 'content-type': mime, 'content-length': end - start + 1, 'accept-ranges': 'bytes', ...(status === 206 ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}), 'content-disposition': 'inline', 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' });
        if (request.method === 'HEAD') return response.end();
        const stream = opened.handle.createReadStream({ start, end, autoClose: true });
        streamOwnsHandle = true;
        stream.on('error', () => { if (!response.headersSent) sendError(response, 404, 'ASSET_FILE_NOT_FOUND', '素材文件不可用。'); else response.destroy(); });
        response.once('close', () => stream.destroy());
        stream.pipe(response);
        return true;
      } finally {
        if (!streamOwnsHandle) await opened.handle.close();
      }
    }

    return false;
  };
}

function sendRangeNotSatisfiable(response, size) {
  response.writeHead(416, { 'content-range': `bytes */${size}`, 'accept-ranges': 'bytes' });
  return response.end();
}
