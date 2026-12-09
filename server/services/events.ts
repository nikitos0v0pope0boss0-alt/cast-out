import type { Db, Queryable } from '../db/index.ts';
import { conflict, notFound } from '../lib/util.ts';
import { changeBalance, lockUser } from './account.ts';
import { getConfig } from './settings.ts';

export async function activeMultiplier(q: Queryable): Promise<number> {
  const [r] = await q.query(
    "SELECT COALESCE(SUM(multiplier_pct - 100), 0) AS extra FROM events WHERE type = 'income_multiplier' AND now() BETWEEN starts_at AND ends_at");
  return 1 + Number(r!.extra) / 100;
}

export async function listEvents(q: Queryable, userId: number) {
  const rows = await q.query(
    `SELECT e.*, (c.user_id IS NOT NULL) AS claimed FROM events e
     LEFT JOIN event_claims c ON c.event_id = e.id AND c.user_id = $1
     WHERE now() BETWEEN e.starts_at AND e.ends_at ORDER BY e.ends_at`, [userId]);
  return rows.map((e) => ({
    id: e.id, title: e.title, description: e.description, type: e.type, multiplier: e.multiplier_pct / 100,
    reward: e.reward, endsAt: e.ends_at.toISOString(), claimed: e.claimed,
  }));
}

export const claimEvent = (db: Db, userId: number, eventId: number) =>
  db.tx(async (q) => {
    const { user } = await lockUser(q, userId);
    const [e] = await q.query("SELECT * FROM events WHERE id = $1 AND type = 'gift' AND now() BETWEEN starts_at AND ends_at", [eventId]);
    if (!e) throw notFound('Событие уже завершилось');
    const ins = await q.query('INSERT INTO event_claims (event_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING 1 AS ok', [eventId, userId]);
    if (!ins.length) throw conflict('Награда уже получена', 'claimed');
    await changeBalance(q, user, e.reward, 'event', { event: e.title });
    return { amount: e.reward as number };
  });

/** Награда раз в N часов. Время проверяется только по часам базы данных. */
export const claimBonus = (db: Db, userId: number) =>
  db.tx(async (q) => {
    const cfg = await getConfig(q);
    const { user } = await lockUser(q, userId);
    if (!user.character) throw conflict('Сначала создай персонажа', 'not_registered');
    const upd = await q.query(
      `UPDATE users SET bonus_claimed_at = clock_timestamp() WHERE id = $1
       AND (bonus_claimed_at IS NULL OR bonus_claimed_at <= clock_timestamp() - make_interval(secs => $2)) RETURNING 1 AS ok`,
      [userId, cfg.economy.bonusIntervalSec]);
    if (!upd.length) throw conflict('Награда ещё не готова', 'bonus_wait');
    await changeBalance(q, user, cfg.economy.bonusAmount, 'timed_bonus');
    return { amount: cfg.economy.bonusAmount };
  });
