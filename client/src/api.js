const KEY = 'chargespot_token';

export const tokenStore = {
  get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
  set: (t) => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch { /* ignore */ } },
};

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const DEMO = Boolean(import.meta.env.VITE_DEMO);

/** window.confirm is blocked inside the hosted demo frame, so the demo skips it. */
export const confirmAction = (msg) => (DEMO ? true : window.confirm(msg));

export async function api(path, { method = 'GET', body, raw = false } = {}) {
  if (DEMO) {
    const { mockApi } = await import('./mock/server.js');
    try {
      return await mockApi(path, { method, body }, tokenStore.get());
    } catch (e) {
      if (e.status === 401 && tokenStore.get()) { tokenStore.set(null); window.dispatchEvent(new Event('chargespot-logout')); }
      throw new ApiError(e.status || 500, e.message);
    }
  }
  const headers = {};
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch('/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  if (raw) {
    if (!res.ok) throw new ApiError(res.status, 'Download failed');
    return res;
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) { tokenStore.set(null); window.dispatchEvent(new Event('chargespot-logout')); }
    throw new ApiError(res.status, data.error || 'Request failed');
  }
  return data;
}

export async function download(path, filename) {
  if (DEMO) {
    if (path.includes('format=pdf')) throw new ApiError(400, 'PDF export works in the full version. Use CSV in this demo.');
    const { reportCsv } = await import('./mock/server.js');
    try { await navigator.clipboard.writeText(reportCsv(path)); }
    catch { throw new ApiError(400, 'Could not copy the CSV in this browser.'); }
    return 'copied';
  }
  const res = await api(path, { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
