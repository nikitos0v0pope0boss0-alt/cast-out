let token = '';
try { token = sessionStorage.getItem('admin-token') ?? ''; } catch { /* storage недоступен */ }

export const hasToken = () => !!token;
export function setToken(t: string) {
  token = t;
  try { t ? sessionStorage.setItem('admin-token', t) : sessionStorage.removeItem('admin-token'); } catch { /* storage недоступен */ }
}

export class ApiError extends Error { constructor(readonly status: number, message: string) { super(message); } }

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch('/api/admin' + path, {
    method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.message ?? 'Ошибка сервера');
  return data as T;
}

export const lave = (milli: number) => (milli / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 3 });
/** Из поля формы в миллилавы. */
export const toMilli = (v: string | number) => Math.round(Number(String(v).replace(',', '.')) * 1000);
export const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
