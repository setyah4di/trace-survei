// Bila frontend dipisah (mis. Vercel), set VITE_API_URL ke alamat backend.
const API_BASE = String(import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function fileUrl(path) {
  if (!path) return path;
  if (/^https?:\/\//.test(path)) return path;
  return `${API_BASE}${path}`;
}

export async function api(path, { method = 'GET', body, headers } = {}) {
  const res = await fetch(`${API_BASE}/api${path}`, {
    method,
    credentials: API_BASE ? 'include' : 'same-origin',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event('ts-unauthorized'));
    throw new Error(data?.error || `Permintaan gagal (${res.status})`);
  }
  return data;
}

export const qs = (obj) => {
  const p = new URLSearchParams();
  Object.entries(obj || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.set(k, v);
  });
  const s = p.toString();
  return s ? `?${s}` : '';
};
