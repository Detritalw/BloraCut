import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { resolveWebAsset } from '../web-assets/catalog.js';
import { assembleWorkbenchDocument, PANEL_NAMES } from '../web-assets/document.js';

export function registerWebAssetRoutes({ sendJson, webRoot = new URL('../../web/', import.meta.url) }) {
  const rootPath = path.resolve(fileURLToPath(webRoot));
  const indexPath = fileURLToPath(new URL('index.html', webRoot));
  return async (request, response, url) => {
    if (request.method === 'GET' && url.pathname === '/') {
      const template = await readFile(indexPath, 'utf8');
      const entries = await Promise.all(PANEL_NAMES.map(async (name) => [name, await readFile(path.join(rootPath, 'panels', `${name}.html`), 'utf8')]));
      const html = assembleWorkbenchDocument(template, Object.fromEntries(entries));
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff' });
      return response.end(html);
    }
    if (request.method !== 'GET') return false;
    const asset = resolveWebAsset(url.pathname, webRoot);
    if (!asset) return false;
    const { relative } = asset;
    const assetPath = fileURLToPath(asset.assetUrl);
    if (assetPath !== rootPath && !assetPath.startsWith(`${rootPath}${process.platform === 'win32' ? '\\' : '/'}`)) return notFound(response, sendJson);
    let source;
    try { source = await readFile(assetPath); }
    catch { return notFound(response, sendJson); }
    const contentType = relative.endsWith('.css') ? 'text/css; charset=utf-8' : relative.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8';
    response.writeHead(200, { 'content-type': contentType, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' });
    return response.end(source);
  };
}

function notFound(response, sendJson) {
  return sendJson(response, 404, { error: { code: 'NOT_FOUND', message: '未找到请求的资源。' } });
}
