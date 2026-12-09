import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function findRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(resolve(dir, 'package.json'))) {
    const up = dirname(dir);
    if (up === dir) return process.cwd();
    dir = up;
  }
  return dir;
}

function loadDotEnv(file: string) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
  }
}

export interface Env {
  production: boolean;
  port: number;
  databaseUrl: string;
  botToken: string;
  botUsername: string;
  appShortName: string;
  publicUrl: string;
  sessionSecret: string;
  adminToken: string;
  webhookSecret: string;
  devAuth: boolean;
  paymentsMode: 'off' | 'test' | 'live';
  trustProxy: boolean;
  uploadsDir: string;
  rootDir: string;
}

export function loadEnv(overrides: Partial<Env> = {}): Env {
  const rootDir = findRoot();
  loadDotEnv(resolve(rootDir, '.env'));
  const e = process.env;
  const production = e.NODE_ENV === 'production';
  const env: Env = {
    production,
    port: Number(e.PORT ?? 3000),
    databaseUrl: e.DATABASE_URL ?? 'postgres://castoutfit:castoutfit@127.0.0.1:5432/castoutfit',
    botToken: e.BOT_TOKEN ?? '',
    botUsername: e.BOT_USERNAME ?? 'cast_outfit_bot',
    appShortName: e.APP_SHORT_NAME ?? 'play',
    publicUrl: (e.PUBLIC_URL ?? '').replace(/\/$/, ''),
    sessionSecret: e.SESSION_SECRET ?? (production ? '' : randomBytes(32).toString('hex')),
    adminToken: e.ADMIN_TOKEN ?? '',
    webhookSecret: e.WEBHOOK_SECRET ?? '',
    devAuth: e.DEV_AUTH === '1',
    paymentsMode: (e.PAYMENTS_MODE as Env['paymentsMode']) ?? (production ? 'off' : 'test'),
    trustProxy: e.TRUST_PROXY === '1',
    uploadsDir: resolve(rootDir, e.UPLOADS_DIR ?? 'uploads'),
    rootDir,
    ...overrides,
  };
  assertSafe(env);
  return env;
}

/** Отказываемся стартовать с небезопасной боевой конфигурацией. */
export function assertSafe(env: Env) {
  if (!['off', 'test', 'live'].includes(env.paymentsMode)) throw new Error('PAYMENTS_MODE: off | test | live');
  if (env.paymentsMode === 'live' && (!env.botToken || env.webhookSecret.length < 16))
    throw new Error('PAYMENTS_MODE=live требует BOT_TOKEN и WEBHOOK_SECRET (от 16 символов)');
  if (!env.production) return;
  const problems: string[] = [];
  if (env.devAuth) problems.push('DEV_AUTH запрещён в production');
  if (env.paymentsMode === 'test') problems.push('PAYMENTS_MODE=test в production раздаёт товары бесплатно');
  if (!env.botToken) problems.push('не задан BOT_TOKEN');
  if (env.sessionSecret.length < 32) problems.push('SESSION_SECRET короче 32 символов');
  if (env.adminToken && env.adminToken.length < 24) problems.push('ADMIN_TOKEN короче 24 символов');
  if (problems.length) throw new Error('Небезопасная конфигурация:\n - ' + problems.join('\n - '));
}
