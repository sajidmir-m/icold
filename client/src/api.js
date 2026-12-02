const KEY = 'icold_token';
export const getToken = () => localStorage.getItem(KEY);
export const setToken = (t) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY));

async function req(method, url, body) {
  const isForm = body instanceof FormData;
  const r = await fetch('/api' + url, {
    method,
    headers: { ...(getToken() ? { Authorization: 'Bearer ' + getToken() } : {}), ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== '/auth/login') { setToken(null); location.href = '/login'; }
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data;
}
export const api = {
  get: (u) => req('GET', u),
  post: (u, b) => req('POST', u, b ?? {}),
  put: (u, b) => req('PUT', u, b),
  del: (u) => req('DELETE', u),
};
export const qs = (o) => {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null));
  return p.toString() ? '?' + p : '';
};
export async function downloadDoc(d) {
  const r = await fetch(`/api/documents/${d.id}/download`, { headers: { Authorization: 'Bearer ' + getToken() } });
  if (!r.ok) return alert('Download failed');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob());
  a.download = d.original_name;
  a.click();
  URL.revokeObjectURL(a.href);
}
