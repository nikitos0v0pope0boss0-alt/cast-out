import { randomInt } from 'node:crypto';
import type { Db } from '../db/index.ts';
import { AppError, bad, conflict } from '../lib/util.ts';
import { changeBalance, lockUser } from './account.ts';

const RATING_REWARD = 5_000; // +5 LAVE за оценку, в милли-LAVE.
const RATING_XP = 10; // +10 опыта за оценку.

export async function listRateableOutfits(db: Db, userId: number) {
  const rows = await db.query(`
    SELECT o.id, o.name, u.id owner_id, COALESCE(u.nickname, 'Игрок') nickname,
      COUNT(DISTINCT r.id)::int ratings,
      COALESCE(SUM(i.base_value),0)::bigint value,
      COALESCE(string_agg(i.name, ', ' ORDER BY i.category), '') items,
      EXISTS(SELECT 1 FROM outfit_ratings mine WHERE mine.outfit_id=o.id AND mine.voter_id=$1) rated
    FROM outfits o JOIN users u ON u.id=o.user_id
    LEFT JOIN LATERAL jsonb_each_text(o.slots) s ON true
    LEFT JOIN user_items ui ON ui.id=s.value::bigint AND ui.user_id=u.id
    LEFT JOIN items i ON i.id=ui.item_id
    LEFT JOIN outfit_ratings r ON r.outfit_id=o.id
    WHERE u.id<>$1 AND u.character IS NOT NULL AND NOT u.banned
      AND o.id=u.active_outfit_id
    GROUP BY o.id,u.id ORDER BY ratings ASC, o.created_at DESC LIMIT 40`, [userId]);
  return rows.map(r => ({ id:Number(r.id), nickname:r.nickname, name:r.name,
    ratings:Number(r.ratings), value:Number(r.value), items:r.items, rated:r.rated }));
}

export async function rateOutfit(db: Db, voterId: number, outfitId: number) {
  return db.tx(async q => {
    const [target] = await q.query(`SELECT o.id,o.user_id FROM outfits o JOIN users u ON u.id=o.user_id
      WHERE o.id=$1 AND o.id=u.active_outfit_id AND u.character IS NOT NULL AND NOT u.banned`, [outfitId]);
    if (!target) throw new AppError(404,'outfit_not_found','Образ больше недоступен');
    const ownerId = Number(target.user_id);
    if (ownerId === voterId) throw bad('Нельзя оценивать собственный образ');
    // Lock in stable ID order to avoid concurrent transfers deadlocking.
    const ids = [voterId, ownerId].sort((a,b)=>a-b);
    for (const id of ids) await lockUser(q,id);
    const [stillActive] = await q.query(`SELECT 1 FROM outfits o JOIN users u ON u.id=o.user_id
      WHERE o.id=$1 AND o.user_id=$2 AND o.id=u.active_outfit_id AND NOT u.banned`, [outfitId,ownerId]);
    if (!stillActive) throw new AppError(404,'outfit_not_found','Этот образ больше не активен');
    const inserted = await q.query(`INSERT INTO outfit_ratings(outfit_id,owner_id,voter_id,amount)
      VALUES($1,$2,$3,$4) ON CONFLICT(outfit_id,voter_id) DO NOTHING RETURNING id`,
      [outfitId,ownerId,voterId,RATING_REWARD]);
    if (!inserted.length) throw conflict('Ты уже оценивал этот образ','already_rated');
    // Оценивающий получает награду, ничего не платит. Владелец образа ничего не получает.
    const { user: voter } = await lockUser(q, voterId);
    await changeBalance(q,voter,RATING_REWARD,'outfit_rating_reward',{outfitId});
    await q.query('UPDATE users SET xp = xp + $2 WHERE id = $1', [voterId, RATING_XP]);
    return { ok:true, paid:0, earned:RATING_REWARD, xp:RATING_XP };
  });
}

// Колесо раз в 12 часов. Призы в милли-LAVE (1000 = 1 LAVE).
// 50% — ноль, 30% — от 10 до 1000 LAVE, 19.9% — от 1000 до 10000 LAVE,
// 0.1% — джекпот от 100000 до 1000000 LAVE.
const WHEEL_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const UNIT_LAVE = 1000;
export function rollWheelPrize(): number {
  const r = randomInt(1000);
  if (r < 500) return 0;
  if (r < 800) return (10 + randomInt(991)) * UNIT_LAVE;
  if (r < 999) return (1000 + randomInt(9001)) * UNIT_LAVE;
  return (100_000 + randomInt(900_001)) * UNIT_LAVE;
}

export async function wheelStatus(db: Db, userId: number) {
  const [r] = await db.query(`SELECT prize, created_at FROM wheel_spins WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1`, [userId]);
  const last = r ? new Date(r.created_at).getTime() : 0;
  const availableAt = last + WHEEL_COOLDOWN_MS;
  return { available: Date.now() >= availableAt, prize: null, availableAt: new Date(availableAt).toISOString(), cooldownHours: 12 };
}

export async function spinWheel(db: Db, userId: number) {
  return db.tx(async q => {
    const { user } = await lockUser(q, userId);
    if (!user.character) throw bad('Сначала создай персонажа');
    const [last] = await q.query(`SELECT created_at FROM wheel_spins WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [userId]);
    if (last && Date.now() < new Date(last.created_at).getTime() + WHEEL_COOLDOWN_MS) throw conflict('Колесо уже крутили — следующая попытка через 12 часов', 'wheel_used');
    const prize = rollWheelPrize();
    await q.query(`INSERT INTO wheel_spins(user_id,prize) VALUES($1,$2)`, [userId, prize]);
    if (prize > 0) await changeBalance(q, user, prize, 'daily_wheel', { prize });
    return { prize: Number(prize), available: false };
  });
}
