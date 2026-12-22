/**
 * Telegram Stars (XTR). За Stars продаются только фиксированные косметические вещи —
 * без случайности. Такие вещи "привязаны": их нельзя продать или поставить в апгрейдер.
 */
import { randomUUID } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import type { Env } from '../env.ts';
import { AppError, conflict, notFound } from '../lib/util.ts';
import { addTransaction, changeBalance, grantItem, lockUser, recompute, removeItem } from './account.ts';

export type BotApi = (method: string, body: object) => Promise<any>;

export const telegramApi = (token: string): BotApi => async (method, body) => {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
  });
  const json = (await res.json()) as { ok: boolean; result?: unknown; description?: string };
  if (!json.ok) throw new AppError(502, 'telegram_error', json.description ?? 'Ошибка Telegram');
  return json.result;
};

export async function shop(q: Queryable, userId: number, mode: Env['paymentsMode']) {
  const products = await q.query(
    `SELECT p.*, EXISTS(SELECT 1 FROM user_items ui WHERE ui.user_id = $1 AND ui.item_id = p.item_id) AS owned
     FROM products p WHERE p.enabled ORDER BY p.stars`, [userId]);
  const history = await q.query(
    `SELECT pm.id, pm.stars, pm.status, pm.mode, pm.created_at, p.title FROM payments pm JOIN products p ON p.id = pm.product_id
     WHERE pm.user_id = $1 AND pm.status <> 'created' ORDER BY pm.created_at DESC LIMIT 30`, [userId]);
  return {
    mode,
    products: products.map((p) => ({ id: p.id, title: p.title, description: p.description, stars: p.stars, itemId: p.item_id, owned: p.owned })),
    history: history.map((h) => ({ id: h.id, title: h.title, stars: h.stars, status: h.status, mode: h.mode, createdAt: h.created_at.toISOString() })),
  };
}

export async function createPayment(db: Db, env: Env, bot: BotApi, userId: number, productId: number) {
  if (env.paymentsMode === 'off') throw conflict('Покупки пока отключены', 'payments_off');
  const [p] = await db.query('SELECT * FROM products WHERE id = $1 AND enabled', [productId]);
  if (!p) throw notFound('Товар недоступен');
  if (p.item_id !== null) {
    const [owned] = await db.query('SELECT 1 FROM user_items WHERE user_id = $1 AND item_id = $2', [userId, p.item_id]);
    if (owned) throw conflict('Эта вещь уже у тебя', 'owned');
  }
  const id = randomUUID();
  await db.query('INSERT INTO payments (id, user_id, product_id, stars, mode) VALUES ($1,$2,$3,$4,$5)', [id, userId, p.id, p.stars, env.paymentsMode]);
  if (env.paymentsMode === 'test') return { paymentId: id, mode: 'test' as const, invoiceLink: null };
  const invoiceLink = await bot('createInvoiceLink', {
    title: p.title, description: p.description, payload: id, provider_token: '', currency: 'XTR',
    prices: [{ label: p.title, amount: p.stars }],
  });
  return { paymentId: id, mode: 'live' as const, invoiceLink: invoiceLink as string };
}

/** Выдача товара. Повторный вызов с тем же платежом или charge_id ничего не начисляет. */
export async function fulfill(db: Db, paymentId: string, chargeId: string, expect: { mode: 'test' | 'live'; userId?: number }) {
  return db.tx(async (q) => {
    const [head] = await q.query('SELECT user_id FROM payments WHERE id = $1', [paymentId]);
    if (!head || (expect.userId !== undefined && head.user_id !== expect.userId)) throw notFound('Платёж не найден');
    await lockUser(q, head.user_id, { allowBanned: true });
    const [pm] = await q.query(
      'SELECT pm.*, p.item_id, p.title, p.kind, p.tier, p.lave FROM payments pm JOIN products p ON p.id = pm.product_id WHERE pm.id = $1 FOR UPDATE OF pm', [paymentId]);
    if (pm!.mode !== expect.mode) throw conflict('Неверный режим платежа', 'mode');
    if (pm!.status !== 'created') return { credited: false };
    const [dup] = await q.query('SELECT 1 FROM payments WHERE charge_id = $1', [chargeId]);
    if (dup) return { credited: false };
    let userItemId: number | null = null;
    if (pm!.kind === 'subscription') {
      // Подписку только повышаем: покупка серебра у золотого игрока ничего не понижает.
      await q.query(`UPDATE users SET pass_tier = $2 WHERE id = $1 AND (pass_tier = 'free' OR ($2 = 'gold' AND pass_tier = 'silver'))`, [pm!.user_id, pm!.tier]);
    } else if (pm!.kind === 'lave') {
      const { user } = await lockUser(q, pm!.user_id, { allowBanned: true });
      await changeBalance(q, user, Number(pm!.lave), 'stars_lave', { stars: pm!.stars, product: pm!.title });
    } else {
      const got = await grantItem(q, pm!.user_id, pm!.item_id, { source: 'shop', label: 'Магазин Stars', bound: true });
      userItemId = got.userItemId;
    }
    await q.query("UPDATE payments SET status = 'paid', charge_id = $2, paid_at = now(), user_item_id = $3 WHERE id = $1", [paymentId, chargeId, userItemId]);
    await addTransaction(q, pm!.user_id, 'stars_purchase', 0, { stars: pm!.stars, product: pm!.title, mode: pm!.mode });
    await recompute(q, pm!.user_id);
    return { credited: true };
  });
}

export async function refund(db: Db, bot: BotApi, paymentId: string) {
  const [pm] = await db.query('SELECT pm.*, u.tg_id FROM payments pm JOIN users u ON u.id = pm.user_id WHERE pm.id = $1', [paymentId]);
  if (!pm || pm.status !== 'paid') throw conflict('Вернуть можно только оплаченный платёж', 'not_paid');
  if (pm.mode === 'live') await bot('refundStarPayment', { user_id: pm.tg_id, telegram_payment_charge_id: pm.charge_id });
  await markRefunded(db, paymentId);
}

export async function markRefunded(db: Db, paymentId: string) {
  await db.tx(async (q) => {
    const [head] = await q.query('SELECT user_id FROM payments WHERE id = $1', [paymentId]);
    if (!head) return;
    await lockUser(q, head.user_id, { allowBanned: true });
    const upd = await q.query("UPDATE payments SET status = 'refunded' WHERE id = $1 AND status = 'paid' RETURNING user_item_id", [paymentId]);
    if (!upd.length) return;
    await removeItem(q, head.user_id, upd[0]!.user_item_id);
    await addTransaction(q, head.user_id, 'stars_refund', 0, { paymentId });
    await recompute(q, head.user_id);
  });
}

/** Обработка обновлений бота: pre_checkout_query, successful_payment, refunded_payment, команды. */
export async function handleUpdate(db: Db, env: Env, bot: BotApi, update: any) {
  const pre = update.pre_checkout_query;
  if (pre) {
    const [pm] = await db.query(
      `SELECT pm.stars, pm.status, pm.mode, u.tg_id, u.banned,
         EXISTS(SELECT 1 FROM user_items ui WHERE ui.user_id = u.id AND ui.item_id = p.item_id) AS owned
       FROM payments pm JOIN users u ON u.id = pm.user_id JOIN products p ON p.id = pm.product_id WHERE pm.id = $1`,
      [String(pre.invoice_payload)]);
    const ok = env.paymentsMode === 'live' && !!pm && pm.mode === 'live' && pm.status === 'created' && !pm.banned && !pm.owned
      && pre.currency === 'XTR' && pre.total_amount === pm.stars && pre.from?.id === pm.tg_id;
    await bot('answerPreCheckoutQuery', { pre_checkout_query_id: pre.id, ok, ...(ok ? {} : { error_message: 'Покупка недоступна. Открой магазин и попробуй снова.' }) });
    return;
  }
  const m = update.message;
  if (!m) return;
  const paid = m.successful_payment;
  if (paid && paid.currency === 'XTR') {
    const [pm] = await db.query('SELECT stars FROM payments WHERE id = $1', [String(paid.invoice_payload)]);
    if (!pm || pm.stars !== paid.total_amount) { console.error('[payments] несовпадение платежа', paid.telegram_payment_charge_id); return; }
    await fulfill(db, String(paid.invoice_payload), String(paid.telegram_payment_charge_id), { mode: 'live' });
    return;
  }
  if (m.refunded_payment) { await markRefunded(db, String(m.refunded_payment.invoice_payload)); return; }
  const command = /^\/(start|paysupport|terms)\b/.exec(m.text ?? '')?.[1];
  if (!command) return;
  const text = command === 'start' ? 'CAST OUTFIT — собери свой архив.'
    : command === 'paysupport' ? 'Вопрос по оплате? Опиши его ответным сообщением и приложи дату покупки — мы проверим и при необходимости вернём Stars.'
    : 'За Stars продаются только фиксированные косметические предметы. LAVE — игровая валюта без денежной стоимости, её нельзя вывести или обменять.';
  await bot('sendMessage', {
    chat_id: m.chat.id, text,
    ...(command === 'start' && env.publicUrl ? { reply_markup: { inline_keyboard: [[{ text: 'Играть', web_app: { url: env.publicUrl } }]] } } : {}),
  });
}
