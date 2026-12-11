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

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const LOGO_ALLOWED_MIME = new Set(['image/jpeg', 'image/png']);

export async function uploadMedia({ file, purpose, token, businessId }) {
  if (!file) throw new Error('Select an image file to upload');
  const contentType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
  const allowed = purpose === 'BUSINESS_LOGO' ? LOGO_ALLOWED_MIME : ALLOWED_IMAGE_MIME;
  if (!allowed.has(contentType)) {
    throw new Error(
      purpose === 'BUSINESS_LOGO'
        ? 'Business logo must be a PNG or JPEG image'
        : 'Only JPEG, PNG, and WebP images are supported'
    );
  }
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
    throw new Error('Image file size must be between 1 byte and 10 MB');
  }

  const presign = await api('/files/presign-upload', {
    method: 'POST',
    token,
    businessId,
    body: {
      purpose,
      content_type: contentType,
      file_size: file.size,
      file_name: file.name || 'image',
    },
  });
  const target = presign.data;
  const resolvedKey = target?.object_key || target?.key;

  try {
    const putRes = await fetch(target.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: file,
    });
    if (putRes.ok) {
      return {
        key: resolvedKey,
        object_key: resolvedKey,
        content_type: contentType,
        size_bytes: file.size,
        mode: 'presigned',
      };
    }
  } catch {
    // Browser CORS or internal endpoint fallback -> stream via API server proxy
  }

  const fallbackRes = await fetch('/api/files/upload', {
    method: 'POST',
    headers: {
      'Content-Type': contentType,
      'X-Upload-Purpose': purpose,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(businessId ? { 'X-Business-Id': businessId } : {}),
    },
    body: file,
  });
  const fallbackText = await fallbackRes.text();
  let fallbackData = {};
  try {
    fallbackData = fallbackText ? JSON.parse(fallbackText) : {};
  } catch {
    fallbackData = { error: fallbackText || 'Upload failed' };
  }
  if (!fallbackRes.ok) {
    const err = new Error(fallbackData.error || `Upload failed (${fallbackRes.status})`);
    err.status = fallbackRes.status;
    throw err;
  }
  const fbKey = fallbackData.data?.object_key || fallbackData.data?.key;
  return { ...fallbackData.data, key: fbKey, object_key: fbKey, mode: 'proxy' };
}

export async function fetchPresignedView(key, { token, businessId } = {}) {
  if (!key) return null;
  const res = await api('/files/presign-view', {
    token,
    businessId,
    query: { key },
  });
  return res.data?.view_url || null;
}

export async function fetchPresignedViews(keys, { token, businessId } = {}) {
  const unique = [...new Set((keys || []).filter(Boolean))].slice(0, 100);
  if (!unique.length) return {};
  const res = await api('/files/presign-views', {
    method: 'POST',
    token,
    businessId,
    body: { keys: unique },
  });
  return res.data?.urls || {};
}
