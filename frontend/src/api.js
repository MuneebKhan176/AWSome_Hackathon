export async function api(path, { body, token } = {}) {
  const res = await fetch(`/api/auth/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  }).catch(() => { throw new Error('Cannot reach the server. Is the backend running?'); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Cannot reach the server'), { status: res.status });
  return data;
}
