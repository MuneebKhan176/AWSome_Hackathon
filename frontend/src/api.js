const AUTH_PATHS = new Set(['signup', 'login', 'me']);

export async function api(path, { method, body, token, businessId, query, headers } = {}) {
  const cleanPath = path.replace(/^\/+/, '');
  const base = AUTH_PATHS.has(cleanPath) ? '/api/auth/' : '/api/';
  const params = query
    ? new URLSearchParams(
        Object.entries(query)
          .filter(([, v]) => v !== undefined && v !== null && v !== '')
          .map(([k, v]) => [k, String(v)])
      )
    : null;
  const url = base + cleanPath + (params?.size ? `?${params}` : '');
  let response;
  try {
    response = await fetch(url, {
      method: method || (body ? 'POST' : 'GET'),
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(businessId ? { 'X-Business-Id': businessId } : {}),
        ...(headers || {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw Object.assign(new Error('Cannot reach Karobar API. Check that the backend is running.'), { status: 0 });
  }
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text || 'Unexpected server response' }; }
  if (!response.ok) {
    const error = new Error(data.error || data.message || `Request failed (${response.status})`);
    Object.assign(error, { status: response.status, code: data.code, requestId: data.requestId, details: data.details });
    throw error;
  }
  return data;
}
