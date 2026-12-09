import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { ZodError } from 'zod';
import type { Db } from './db/index.ts';
import type { Env } from './env.ts';
import { Router } from './http/router.ts';
import { readSession } from './lib/auth.ts';
import { AppError, rateLimiter, safeEqual } from './lib/util.ts';
import { adminRoutes } from './routes/admin.ts';
import { gameRoutes } from './routes/game.ts';
import { handleUpdate, telegramApi, type BotApi } from './services/payments.ts';

export interface App {
  router: Router; db: Db; env: Env; bot: BotApi;
  limits: { auth: (k: string) => void; user: (k: string) => void; admin: (k: string) => void };
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff': 'font/woff', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};

async function readBody(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new AppError(413, 'too_large', 'Слишком большой запрос');
    chunks.push(chunk);
  }
  if (!size) return undefined;
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new AppError(400, 'bad_json', 'Некорректный JSON'); }
}

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(data ?? { ok: true }));
}

async function serveFile(res: ServerResponse, root: string, rel: string, cache: string) {
  const file = resolve(root, '.' + sep + rel);
  if (file !== root && !file.startsWith(root + sep)) return false;
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return false;
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'content-length': info.size, 'cache-control': cache, 'x-content-type-options': 'nosniff' });
  createReadStream(file).pipe(res);
  return true;
}

export function createApp(db: Db, env: Env, bot: BotApi = telegramApi(env.botToken), perMinute = { auth: 30, user: 240, admin: 600 }) {
  const app: App = {
    router: new Router(), db, env, bot,
    limits: { auth: rateLimiter(perMinute.auth), user: rateLimiter(perMinute.user), admin: rateLimiter(perMinute.admin) },
  };
  gameRoutes(app);
  adminRoutes(app);
  app.router.add('POST', '/api/telegram/webhook', 'public', async ({ req, body }) => {
    const secret = String(req.headers['x-telegram-bot-api-secret-token'] ?? '');
    if (!env.webhookSecret || !safeEqual(secret, env.webhookSecret)) throw new AppError(401, 'unauthorized', 'bad secret');
    await handleUpdate(db, env, bot, body ?? {});
    return { ok: true };
  });
  app.router.add('GET', '/api/health', 'public', async () => { await db.query('SELECT 1'); return { ok: true, driver: db.driver }; });

  const dist = resolve(env.rootDir, 'dist');

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    try {
      const path = decodeURIComponent(url.pathname);
      if (!path.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: { code: 'method', message: 'Method not allowed' } });
        if (path.startsWith('/uploads/') && await serveFile(res, env.uploadsDir, path.slice(9), 'public, max-age=31536000, immutable')) return;
        const rel = path === '/' ? 'index.html' : path === '/admin' || path === '/admin/' ? 'admin.html' : path.slice(1);
        if (await serveFile(res, dist, rel, rel.endsWith('.html') ? 'no-cache' : 'public, max-age=3600')) return;
        return json(res, 404, { error: { code: 'not_found', message: 'Не найдено' } });
      }
      const found = app.router.match(req.method ?? 'GET', path);
      if (!found) throw new AppError(404, 'not_found', 'Нет такого метода');
      const ip = (env.trustProxy && String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim()) || req.socket.remoteAddress || '';
      let userId = 0;
      const bearer = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
      if (found.route.access === 'user') {
        userId = readSession(bearer, env.sessionSecret);
        app.limits.user(String(userId));
        const [u] = await db.query('SELECT banned, ban_reason FROM users WHERE id = $1', [userId]);
        if (!u) throw new AppError(401, 'unauthorized', 'Нужно войти заново');
        if (u.banned) throw new AppError(403, 'banned', u.ban_reason || 'Аккаунт заблокирован');
      } else if (found.route.access === 'admin') {
        app.limits.admin(ip);
        if (!env.adminToken || !safeEqual(bearer, env.adminToken)) throw new AppError(401, 'unauthorized', 'Неверный токен администратора');
      }
      const body = req.method === 'GET' ? undefined : await readBody(req, found.route.bodyLimit);
      json(res, 200, await found.route.handler({ req, params: found.params, query: url.searchParams, body, ip, userId }));
    } catch (e) {
      if (res.headersSent) return res.end();
      if (e instanceof AppError) return json(res, e.status, { error: { code: e.code, message: e.message } });
      if (e instanceof ZodError) {
        const i = e.issues[0]!;
        return json(res, 400, { error: { code: 'validation', message: /[а-яё]/i.test(i.message) ? i.message : `${i.path.join('.') || 'данные'}: ${i.message}` } });
      }
      if (e instanceof URIError) return json(res, 400, { error: { code: 'bad_request', message: 'Некорректный адрес' } });
      console.error(`[api] ${req.method} ${url.pathname}`, e);
      json(res, 500, { error: { code: 'internal', message: 'Что-то сломалось на сервере' } });
    }
  });
}
