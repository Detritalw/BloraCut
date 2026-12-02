export function sendJson(response, status, body, headers = {}) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

export function sendError(response, status, code, message, details) {
  return sendJson(response, status, { error: { code, message, ...(details ? { details } : {}) } });
}

export function decodeRouteParameter(value) {
  try {
    const decoded = decodeURIComponent(value);
    if (!decoded || decoded.includes('/') || decoded.includes('\0')) throw new TypeError('Invalid route parameter');
    return decoded;
  } catch {
    throw Object.assign(new Error('路径参数编码无效。'), {
      status: 400,
      code: 'INVALID_PATH_PARAMETER',
    });
  }
}

export async function readJson(request, { maxBytes = 16_384 } = {}) {
  const contentType = request.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().includes('application/json')) throw Object.assign(new Error('Content-Type 必须为 application/json'), { status: 415, code: 'UNSUPPORTED_CONTENT_TYPE' });
  const declared = Number(request.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) {
    // Reject before buffering anything. resume() keeps draining the socket in
    // the background so the client reliably receives the 413 response even
    // while it is still sending the oversized body.
    request.resume();
    throw Object.assign(new Error('请求体过大'), { status: 413, code: 'REQUEST_TOO_LARGE' });
  }
  const chunks = [];
  let size = 0;
  // Manual data/end consumption (no for-await): breaking out of a for-await
  // would destroy the socket before the client can read our 413 response.
  await new Promise((resolve, reject) => {
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        request.removeAllListeners('data');
        request.resume(); // keep draining in background; stop buffering
        reject(Object.assign(new Error('请求体过大'), { status: 413, code: 'REQUEST_TOO_LARGE' }));
        return;
      }
      chunks.push(chunk);
    });
    request.once('end', resolve);
    request.once('error', reject);
    request.once('aborted', () => reject(Object.assign(new Error('请求体传输中断'), { status: 400, code: 'REQUEST_ABORTED' })));
  });
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('请求体必须是有效 JSON'), { status: 400, code: 'INVALID_JSON' }); }
}
