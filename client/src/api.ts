import type { Catalog, PlayerState } from '../../shared/domain.ts';

declare global { interface Window { Telegram?: { WebApp?: any } } }
export const tg = () => window.Telegram?.WebApp;

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

let token = '';

function credentials() {
  const app = tg();
  if (app?.initData) return { initData: app.initData as string };
  // Локальная разработка вне Telegram (сервер примет это только при DEV_AUTH=1).
  const q = new URLSearchParams(location.search);
  let dev = q.get('dev') ?? '';
  try { dev ||= localStorage.getItem('dev-user') ?? ''; } catch { /* storage недоступен */ }
  dev ||= String(Math.floor(Math.random() * 1e9));
  try { localStorage.setItem('dev-user', dev); } catch { /* storage недоступен */ }
  return { devUser: dev, startParam: q.get('startapp') ?? undefined };
}

export async function login() {
  const res = await request<{ token: string; state: PlayerState; catalog: Catalog }>('POST', '/api/auth', credentials(), false);
  token = res.token;
  return res;
}

export async function request<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw new ApiError(0, 'network', 'Нет связи с сервером'); }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && retry) { await login(); return request<T>(method, path, body, false); }
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Ошибка сервера');
  return data as T;
}

/** Повторяет запрос при обрыве связи. Безопасно только для идемпотентных (с requestId). */
export async function retrying<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i >= attempts || !(e instanceof ApiError) || (e.status !== 0 && e.status < 500)) throw e;
      await new Promise((r) => setTimeout(r, 700 * i));
    }
  }
}

export const requestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export const haptic = (kind: 'light' | 'medium' | 'success' | 'error') => {
  const h = tg()?.HapticFeedback;
  if (!h) return;
  try { kind === 'success' || kind === 'error' ? h.notificationOccurred(kind) : h.impactOccurred(kind); } catch { /* старый клиент */ }
};
