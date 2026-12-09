import { z } from 'zod';
import { CATEGORIES } from '../../shared/domain.ts';
import type { App } from '../app.ts';
import { signSession, verifyInitData, type TgUser } from '../lib/auth.ts';
import { AppError, bad, sha256 } from '../lib/util.ts';
import { openCase } from '../services/cases.ts';
import { getCatalog } from '../services/catalog.ts';
import { claimBonus, claimEvent, listEvents } from '../services/events.ts';
import { activateOutfit, createOutfit, deleteOutfit, equip, sellItem, updateOutfit } from '../services/outfits.ts';
import { createPayment, fulfill, shop } from '../services/payments.ts';
import { getState, readState, register, updateProfile, upsertTelegramUser } from '../services/players.ts';
import { leaderboard } from '../services/rating.ts';
import { referralSummary } from '../services/referrals.ts';
import { quote, upgrade } from '../services/upgrader.ts';

const id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const requestId = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
const slots = z.record(z.string(), id);

export function gameRoutes({ router, db, env, bot, limits }: App) {
  const state = (userId: number) => readState(db, userId);
  /** Выполнить действие и вернуть свежее состояние игрока вместе с результатом. */
  const withState = async <T>(userId: number, result: Promise<T>) => ({ result: await result, state: await state(userId) });

  router.add('POST', '/api/auth', 'public', async ({ body, ip }) => {
    limits.auth(ip);
    const b = z.object({ initData: z.string().max(8192).optional(), devUser: z.string().regex(/^\d{1,12}$/).optional(), startParam: z.string().max(64).optional() }).parse(body);
    let tg: TgUser, startParam: string | undefined;
    if (b.initData) ({ user: tg, startParam } = verifyInitData(b.initData, env.botToken));
    else if (env.devAuth && !env.production && b.devUser) { tg = { id: Number(b.devUser), first_name: 'Dev' }; startParam = b.startParam; }
    else throw new AppError(401, 'need_telegram', 'Открой игру внутри Telegram');
    const user = await upsertTelegramUser(db, tg, sha256(env.sessionSecret + ip).slice(0, 32), startParam);
    if (user.banned) throw new AppError(403, 'banned', user.ban_reason || 'Аккаунт заблокирован');
    return { token: signSession(user.id, env.sessionSecret), state: await getState(db, user.id, { logOffline: true }), catalog: await getCatalog(db) };
  });

  router.add('GET', '/api/state', 'user', ({ userId }) => getState(db, userId));
  router.add('GET', '/api/catalog', 'user', () => getCatalog(db));

  router.add('POST', '/api/register', 'user', ({ userId, body }) => withState(userId, register(db, userId, body ?? {})));
  router.add('PATCH', '/api/profile', 'user', ({ userId, body }) => withState(userId, updateProfile(db, userId, body ?? {})));

  router.add('POST', '/api/cases/:id/open', 'user', ({ userId, params, body }) => {
    const b = z.object({ requestId, free: z.boolean().default(false), expectedPrice: z.number().int().optional() }).parse(body);
    return withState(userId, openCase(db, userId, { caseId: id.parse(params.id), ...b }));
  });

  router.add('POST', '/api/equip', 'user', ({ userId, body }) => {
    const b = z.object({ category: z.enum(CATEGORIES), userItemId: id.nullable() }).parse(body);
    return withState(userId, equip(db, userId, b.category, b.userItemId));
  });
  router.add('POST', '/api/outfits', 'user', ({ userId, body }) => {
    const b = z.object({ name: z.string(), slots: slots.default({}) }).parse(body);
    return withState(userId, createOutfit(db, userId, b.name, b.slots));
  });
  router.add('PATCH', '/api/outfits/:id', 'user', ({ userId, params, body }) => {
    const b = z.object({ name: z.string().optional(), slots: slots.optional() }).parse(body);
    return withState(userId, updateOutfit(db, userId, id.parse(params.id), b));
  });
  router.add('POST', '/api/outfits/:id/activate', 'user', ({ userId, params }) => withState(userId, activateOutfit(db, userId, id.parse(params.id))));
  router.add('DELETE', '/api/outfits/:id', 'user', ({ userId, params }) => withState(userId, deleteOutfit(db, userId, id.parse(params.id))));
  router.add('POST', '/api/items/:id/sell', 'user', ({ userId, params }) => withState(userId, sellItem(db, userId, id.parse(params.id))));

  const upgradeInput = z.object({ userItemId: id, targetItemId: id, stake: z.number().int().min(0).max(1e13).default(0) });
  router.add('POST', '/api/upgrade/quote', 'user', ({ userId, body }) => {
    const b = upgradeInput.parse(body);
    return quote(db, userId, b.userItemId, b.targetItemId, b.stake);
  });
  router.add('POST', '/api/upgrade', 'user', ({ userId, body }) => {
    const b = upgradeInput.extend({ expectedChance: z.number().min(0).max(1), requestId }).parse(body);
    return withState(userId, upgrade(db, userId, b));
  });

  router.add('POST', '/api/bonus/claim', 'user', ({ userId }) => withState(userId, claimBonus(db, userId)));
  router.add('GET', '/api/events', 'user', ({ userId }) => listEvents(db, userId));
  router.add('POST', '/api/events/:id/claim', 'user', ({ userId, params }) => withState(userId, claimEvent(db, userId, id.parse(params.id))));

  router.add('GET', '/api/leaderboard', 'user', ({ userId, query }) =>
    leaderboard(db, z.enum(['income', 'value', 'legendary', 'level']).parse(query.get('kind') ?? 'income'), userId));
  router.add('GET', '/api/referrals', 'user', ({ userId }) =>
    referralSummary(db, userId, (code) => `https://t.me/${env.botUsername}/${env.appShortName}?startapp=ref_${code}`));
  router.add('GET', '/api/history', 'user', async ({ userId }) =>
    (await db.query('SELECT id, type, amount, balance_after, meta, created_at FROM transactions WHERE user_id = $1 ORDER BY id DESC LIMIT 60', [userId]))
      .map((t) => ({ id: t.id, type: t.type, amount: t.amount, meta: t.meta, createdAt: t.created_at.toISOString() })));

  router.add('GET', '/api/shop', 'user', ({ userId }) => shop(db, userId, env.paymentsMode));
  router.add('POST', '/api/shop/invoice', 'user', ({ userId, body }) => createPayment(db, env, bot, userId, id.parse(body?.productId)));
  router.add('POST', '/api/shop/test-pay', 'user', ({ userId, body }) => {
    if (env.paymentsMode !== 'test' || env.production) throw bad('Тестовые платежи отключены');
    const paymentId = z.string().uuid().parse(body?.paymentId);
    return withState(userId, fulfill(db, paymentId, `test-${paymentId}`, { mode: 'test', userId }));
  });
}
