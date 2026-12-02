// JSON API client shared by all feature panels. No project state lives here.
// Errors carry the server's structured code/status so panels can react to
// specific failures (e.g. REVISION_CONFLICT) instead of matching messages.
export class ApiError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR', details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function createApi({ fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
  return async function api(path, options = {}) {
    let response;
    try {
      response = await fetchImpl(path, { ...options, headers: { ...(options.body ? { 'content-type': 'application/json' } : {}), ...options.headers } });
    } catch {
      throw new ApiError('无法连接本机服务，请确认 BloraCut 仍在运行。', { code: 'NETWORK_ERROR' });
    }
    let body = null;
    try { body = await response.json(); } catch { /* non-JSON error body */ }
    if (!response.ok) {
      throw new ApiError(body?.error?.message ?? `请求失败（HTTP ${response.status}）`, { status: response.status, code: body?.error?.code ?? 'HTTP_ERROR', details: body?.error?.details });
    }
    if (body === null) throw new ApiError('服务返回了无效响应。', { status: response.status, code: 'INVALID_RESPONSE' });
    return body;
  };
}
