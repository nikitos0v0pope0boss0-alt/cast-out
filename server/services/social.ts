import { randomInt } from 'node:crypto';
import type { Db } from '../db/index.ts';
import { AppError, bad, conflict } from '../lib/util.ts';
import { changeBalance, lockUser } from './account.ts';

const RATING_PRICE = 10_000; // 10 LAVE; database/API use milli-LAVE.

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
      [outfitId,ownerId,voterId,RATING_PRICE]);
    if (!inserted.length) throw conflict('Ты уже оценивал этот образ','already_rated');
    const [voter] = await q.query('SELECT * FROM users WHERE id=$1', [voterId]);
    const [owner] = await q.query('SELECT * FROM users WHERE id=$1', [ownerId]);
    // Re-fetch locked rows after lockUser settled passive income.
    if (!voter || !owner) throw new AppError(404,'user_not_found','Игрок не найден');
    await changeBalance(q,voter,-RATING_PRICE,'outfit_rating_paid',{outfitId,ownerId});
    await changeBalance(q,owner,RATING_PRICE,'outfit_rating_received',{outfitId,voterId});
    return { ok:true, paid:RATING_PRICE, earned:RATING_PRICE };
  });
}

const WHEEL_PRIZES = [0,0,0,1_000,1_000,2_000,5_000,10_000,25_000,50_000];
export async function wheelStatus(db: Db, userId: number) {
  const [r] = await db.query(`SELECT prize,created_at FROM daily_wheel_spins WHERE user_id=$1 AND spin_date=CURRENT_DATE`,[userId]);
  return { available:!r, prize:r ? Number(r.prize) : null, spunAt:r?.created_at?.toISOString?.() ?? null };
}

export async function spinWheel(db: Db, userId: number) {
  return db.tx(async q => {
    const { user } = await lockUser(q,userId);
    if (!user.character) throw bad('Сначала создай персонажа');
    const prize = WHEEL_PRIZES[randomInt(WHEEL_PRIZES.length)];
    const rows = await q.query(`INSERT INTO daily_wheel_spins(user_id,spin_date,prize)
      VALUES($1,CURRENT_DATE,$2) ON CONFLICT(user_id,spin_date) DO NOTHING RETURNING prize`,[userId,prize]);
    if (!rows.length) throw conflict('Сегодня ты уже крутил колесо','wheel_used');
    if (prize > 0) await changeBalance(q,user,prize,'daily_wheel',{prize});
    return { prize:Number(prize), available:false };
  });
}
