/**
 * Ядро экономики. Любое изменение баланса или дохода идёт так:
 * транзакция → блокировка строки игрока → начисление пассивного дохода по СТАРОЙ ставке → изменение → пересчёт.
 * Время берётся только из PostgreSQL; клиентские часы нигде не участвуют.
 */
import { UNIT } from '../../shared/domain.ts';
import type { Queryable, Row } from '../db/index.ts';
import { AppError, notFound } from '../lib/util.ts';
import { getConfig } from './settings.ts';

export interface Locked { user: Row; earned: number }

export async function lockUser(q: Queryable, userId: number, opts: { allowBanned?: boolean } = {}): Promise<Locked> {
  const [user] = await q.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [userId]);
  if (!user) throw new AppError(401, 'unauthorized', 'Аккаунт не найден');
  if (user.banned && !opts.allowBanned) throw new AppError(403, 'banned', user.ban_reason || 'Аккаунт заблокирован');
  const earned = await settle(q, user);
  return { user, earned };
}

/** Начисляет доход с прошлого расчёта (не больше офлайн-лимита), с учётом событий-множителей. */
export async function settle(q: Queryable, user: Row): Promise<number> {
  const cfg = await getConfig(q);
  const [t] = await q.query(
    `WITH w AS (
       SELECT u.last_accrual AS a, clock_timestamp() AS now FROM users u WHERE u.id = $1
     ), r AS (
       SELECT now, GREATEST(a, now - make_interval(secs => $2)) AS a FROM w
     )
     SELECT r.now::text AS now,
       GREATEST(0, EXTRACT(EPOCH FROM (r.now - r.a))) AS secs,
       COALESCE((SELECT SUM((e.multiplier_pct - 100) / 100.0 *
                  GREATEST(0, EXTRACT(EPOCH FROM (LEAST(e.ends_at, r.now) - GREATEST(e.starts_at, r.a)))))
                 FROM events e WHERE e.type = 'income_multiplier' AND e.ends_at > r.a AND e.starts_at < r.now), 0) AS extra
     FROM r`,
    [user.id, cfg.economy.offlineCapSec],
  );
  // banned-игроки не копят доход
  const earned = user.banned ? 0 : Math.floor(user.income_rate * (Number(t!.secs) + Number(t!.extra)));
  // Если за интервал не набралась даже единица, время не сдвигаем — дробный остаток не теряется.
  if (earned > 0 || user.income_rate === 0 || user.banned) {
    await q.query('UPDATE users SET balance = balance + $2, last_accrual = $3::timestamptz WHERE id = $1', [user.id, earned, t!.now]);
    user.balance += earned;
  }
  return earned;
}

export async function addTransaction(q: Queryable, userId: number, type: string, amount: number, meta: object = {}) {
  await q.query(
    'INSERT INTO transactions (user_id, type, amount, balance_after, meta) SELECT id, $2, $3, balance, $4 FROM users WHERE id = $1',
    [userId, type, amount, JSON.stringify(meta)],
  );
}

/** Единственная точка изменения баланса (кроме пассивного дохода). */
export async function changeBalance(q: Queryable, user: Row, amount: number, type: string, meta: object = {}) {
  if (user.balance + amount < 0) throw new AppError(402, 'not_enough', `Не хватает ${Math.ceil((-amount - user.balance) / UNIT)} LAVE`);
  await q.query('UPDATE users SET balance = balance + $2 WHERE id = $1', [user.id, amount]);
  user.balance += amount;
  await addTransaction(q, user.id, type, amount, meta);
}

/** Пересчёт кэшированных показателей (доход активного образа, стоимость коллекции и т.д.). */
export async function recompute(q: Queryable, userId: number) {
  await q.query(
    `UPDATE users u SET
       income_rate = COALESCE((
         SELECT SUM(i.income) FROM outfits o
         CROSS JOIN LATERAL jsonb_each_text(o.slots) s
         JOIN user_items ui ON ui.id = s.value::bigint AND ui.user_id = u.id
         JOIN items i ON i.id = ui.item_id
         WHERE o.id = u.active_outfit_id), 0),
       collection_value = c.value, items_count = c.n, legendary_count = c.leg
     FROM (
       SELECT COALESCE(SUM(i.base_value), 0) AS value, COUNT(ui.id) AS n,
              COUNT(ui.id) FILTER (WHERE i.rarity IN ('legendary','mythic','archive')) AS leg
       FROM user_items ui JOIN items i ON i.id = ui.item_id WHERE ui.user_id = $1
     ) c
     WHERE u.id = $1`,
    [userId],
  );
}

export async function grantItem(
  q: Queryable, userId: number, itemId: number,
  src: { source: string; label: string; caseId?: number; bound?: boolean },
) {
  const [item] = await q.query('SELECT id FROM items WHERE id = $1', [itemId]);
  if (!item) throw notFound('Предмет не найден');
  const [before] = await q.query('SELECT 1 FROM user_items WHERE user_id = $1 AND item_id = $2 LIMIT 1', [userId, itemId]);
  const [row] = await q.query(
    'INSERT INTO user_items (user_id, item_id, source, source_label, case_id, bound) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [userId, itemId, src.source, src.label, src.caseId ?? null, src.bound ?? false],
  );
  return { userItemId: row!.id as number, isNew: !before };
}

export async function removeItem(q: Queryable, userId: number, userItemId: number) {
  await q.query(
    `UPDATE outfits SET slots = COALESCE((SELECT jsonb_object_agg(key, value) FROM jsonb_each(slots) WHERE value <> to_jsonb($2::bigint)), '{}'::jsonb)
     WHERE user_id = $1`,
    [userId, userItemId],
  );
  await q.query('DELETE FROM user_items WHERE id = $2 AND user_id = $1', [userId, userItemId]);
}

export const levelForXp = (xp: number) => 1 + Math.floor(Math.sqrt(xp / 50));
export const xpForLevel = (level: number) => 50 * (level - 1) ** 2;
export const addXp = (q: Queryable, userId: number, xp: number) => q.query('UPDATE users SET xp = xp + $2 WHERE id = $1', [userId, xp]);
