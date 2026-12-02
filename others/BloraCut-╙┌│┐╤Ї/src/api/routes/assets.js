import { decodeRouteParameter } from '../http.js';

export function registerAssetRoutes({ projects, media, readJson, sendJson, sendError }) {
  return async (request, response, url) => {
    const uploadMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets\/upload$/);
    if (uploadMatch && request.method === 'POST') {
      if (!(request.headers['content-type'] ?? '').toLowerCase().startsWith('application/octet-stream')) return sendError(response, 415, 'UNSUPPORTED_CONTENT_TYPE', '上传须使用 application/octet-stream。');
      const projectId = decodeRouteParameter(uploadMatch[1]);
      if (!projects.get(projectId)) return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
      let filename;
      try { filename = decodeURIComponent(request.headers['x-file-name'] ?? ''); } catch { return sendError(response, 400, 'INVALID_FILENAME', '文件名编码无效。'); }
      if (!filename || !media.supportsFilename(filename)) return sendError(response, 415, 'UNSUPPORTED_MEDIA', '仅支持 MP4/MOV/WebM/MKV 视频或 MP3/WAV/M4A/OGG 音频。');
      const mediaRecord = await media.importStream({ request, filename });
      try {
        const asset = await projects.addImportedAsset(projectId, mediaRecord);
        if (!asset || asset.error) {
          await media.removeAsset(mediaRecord.storageName);
          if (!asset) return sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
          return sendError(response, 422, asset.error, '素材记录无效。');
        }
        return sendJson(response, 201, { asset: { ...asset, mediaUrl: `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(asset.assetId)}/media` } });
      } catch (error) { await media.removeAsset(mediaRecord.storageName); throw error; }
    }

    const assetDeleteMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets\/([^/]+)$/);
    if (assetDeleteMatch && request.method === 'DELETE') {
      const projectId = decodeRouteParameter(assetDeleteMatch[1]);
      const assetId = decodeRouteParameter(assetDeleteMatch[2]);
      const removed = await projects.removeAsset(projectId, assetId);
      if (!removed) return sendError(response, 404, 'ASSET_NOT_FOUND', '未找到该素材。');
      if (removed.error === 'ASSET_IN_USE') return sendError(response, 409, 'ASSET_IN_USE', '素材仍被时间线片段引用，不能删除。');
      if (removed.asset.storageName) await media.removeAsset(removed.asset.storageName);
      return sendJson(response, 200, { assetId, deleted: true });
    }

    const assetMatch = url.pathname.match(/^\/api\/projects\/([^/]+)\/assets$/);
    if (assetMatch && request.method === 'GET') {
      const project = projects.get(decodeRouteParameter(assetMatch[1]));
      return project ? sendJson(response, 200, { assets: project.assets }) : sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
    }
    if (assetMatch && request.method === 'POST') {
      const body = await readJson(request);
      if (!body || typeof body !== 'object' || Array.isArray(body) || !['video', 'audio', 'image', 'other'].includes(body.kind) || typeof body.displayName !== 'string' || !body.displayName.trim() || body.displayName.length > 200 || (body.durationSec !== undefined && (!Number.isFinite(body.durationSec) || body.durationSec <= 0))) return sendError(response, 400, 'INVALID_ASSET', '素材元数据无效。');
      const asset = await projects.addAsset(decodeRouteParameter(assetMatch[1]), body);
      return asset ? sendJson(response, 201, { asset }) : sendError(response, 404, 'PROJECT_NOT_FOUND', '未找到该项目。');
    }
    return false;
  };
}
