import { AppError, hmac, safeEqual } from './util.ts';

export interface TgUser { id: number; username?: string; first_name?: string }

/**
 * Проверка Telegram WebApp initData:
 * secret = HMAC_SHA256(key="WebAppData", bot_token); hash = HMAC_SHA256(secret, data_check_string).
 */
export function verifyInitData(initData: string, botToken: string, maxAgeSec = 86400, nowSec = Date.now() / 1000) {
  const fail = (m: string) => new AppError(401, 'bad_init_data', m);
  if (!botToken) throw fail('Бот не настроен на сервере');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) throw fail('Нет подписи Telegram');
  params.delete('hash');
  const check = [...params].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const expected = hmac(hmac('WebAppData', botToken), check).toString('hex');
  if (!safeEqual(expected, hash)) throw fail('Неверная подпись Telegram');
  const authDate = Number(params.get('auth_date'));
  if (!authDate || nowSec - authDate > maxAgeSec || authDate - nowSec > 300) throw fail('Сессия Telegram устарела, открой игру заново');
  const user = JSON.parse(params.get('user') ?? 'null') as TgUser | null;
  if (!user?.id) throw fail('Нет данных пользователя');
  return { user, startParam: params.get('start_param') ?? undefined };
}

export function signSession(userId: number, secret: string, ttlSec = 86400): string {
  const body = `${userId}.${Math.floor(Date.now() / 1000) + ttlSec}`;
  return `${body}.${hmac(secret, body).toString('base64url')}`;
}

export function readSession(token: string, secret: string): number {
  const [id, exp, sig] = token.split('.');
  if (!id || !exp || !sig || !safeEqual(sig, hmac(secret, `${id}.${exp}`).toString('base64url')) || Number(exp) < Date.now() / 1000)
    throw new AppError(401, 'unauthorized', 'Нужно войти заново');
  return Number(id);
}
