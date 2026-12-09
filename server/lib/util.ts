import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export class AppError extends Error {
  status: number; code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
export const bad = (message: string, code = 'bad_request') => new AppError(400, code, message);
export const notFound = (message = 'Не найдено') => new AppError(404, 'not_found', message);
export const conflict = (message: string, code = 'conflict') => new AppError(409, code, message);

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();

export function safeEqual(a: string, b: string): boolean {
  const x = createHash('sha256').update(a).digest(), y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
}

/** Криптографически стойкий взвешенный выбор. Возвращает выбранный элемент и "бросок". */
export function weightedPick<T extends { weight: number }>(entries: T[], rnd: (n: number) => number = randomInt) {
  const total = entries.reduce((s, e) => s + e.weight, 0);
  if (total <= 0) throw new Error('Пустой пул выпадения');
  const roll = rnd(total);
  let acc = 0;
  for (const e of entries) { acc += e.weight; if (roll < acc) return { entry: e, roll, total }; }
  throw new Error('weightedPick: бросок вне диапазона');
}

/** Простой лимитер (token bucket) в памяти процесса. */
export function rateLimiter(perMinute: number) {
  const buckets = new Map<string, { tokens: number; at: number }>();
  setInterval(() => {
    const old = Date.now() - 120_000;
    for (const [k, b] of buckets) if (b.at < old) buckets.delete(k);
  }, 60_000).unref();
  return (key: string) => {
    const now = Date.now();
    const b = buckets.get(key) ?? { tokens: perMinute, at: now };
    b.tokens = Math.min(perMinute, b.tokens + ((now - b.at) / 60_000) * perMinute);
    b.at = now;
    buckets.set(key, b);
    if (b.tokens < 1) throw new AppError(429, 'rate_limited', 'Слишком много запросов, подожди немного');
    b.tokens -= 1;
  };
}
