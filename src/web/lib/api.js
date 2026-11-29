// JSON API client shared by all feature panels. No project state lives here.
export function createApi() {
  return async function api(path, options = {}) {
    const response = await fetch(path, { ...options, headers: { ...(options.body ? { 'content-type': 'application/json' } : {}), ...options.headers } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error?.message ?? '请求失败');
    return body;
  };
}
