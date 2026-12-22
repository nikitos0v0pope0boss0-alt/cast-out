import type { OpenResult } from '../../shared/domain.ts';
import type { Db } from '../db/index.ts';
import { bad, conflict, notFound, weightedPick } from '../lib/util.ts';
import { addTransaction, addXp, changeBalance, grantItem, lockUser, recompute } from './account.ts';
import { casePool } from './catalog.ts';
import { tryQualify } from './referrals.ts';
import { getConfig } from './settings.ts';

/**
 * Открытие кейса. Результат решает только сервер (crypto.randomInt).
 * requestId делает запрос идемпотентным: повтор после обрыва сети не спишет деньги дважды.
 */
export async function openCase(db: Db, userId: number, input: { caseId: number; requestId: string; free: boolean; expectedPrice?: number }): Promise<OpenResult> {
  const cfg = await getConfig(db);
  const result = await db.tx(async (q) => {
    const { user } = await lockUser(q, userId);
    if (!user.character) throw bad('Сначала создай персонажа', 'not_registered');
    const [done] = await q.query('SELECT * FROM openings WHERE user_id = $1 AND request_id = $2', [userId, input.requestId]);
    if (done) return { userItemId: done.user_item_id, itemId: done.item_id, free: done.free, isNew: done.is_new };

    const [c] = await q.query('SELECT * FROM cases WHERE id = $1 AND enabled', [input.caseId]);
    if (!c) throw notFound('Кейс недоступен');
    if (input.free) {
      if (user.free_cases < 1) throw conflict('Бесплатных кейсов нет', 'no_free_case');
      if (c.slug !== cfg.economy.freeCaseSlug) throw bad('Этот кейс нельзя открыть бесплатно');
    } else if (input.expectedPrice !== undefined && input.expectedPrice !== c.price) {
      throw conflict('Цена кейса изменилась, проверь её ещё раз', 'price_changed');
    }

    const pool = await casePool(q, c);
    if (!pool.length) throw conflict('В кейсе пока нет предметов', 'empty_case');
    if (input.free) await q.query('UPDATE users SET free_cases = free_cases - 1 WHERE id = $1', [userId]);

    const { entry, roll, total } = weightedPick(pool);
    const price = input.free ? 0 : c.price;
    if (price) await changeBalance(q, user, -price, 'case_open', { caseId: c.id, case: c.name, itemId: entry.itemId });
    else await addTransaction(q, userId, 'free_case', 0, { caseId: c.id, case: c.name, itemId: entry.itemId });
    const got = await grantItem(q, userId, entry.itemId, { source: 'case', label: `Кейс «${c.name}»`, caseId: c.id });
    await q.query(
      `INSERT INTO openings (user_id, case_id, item_id, user_item_id, price, free, is_new, roll, total_weight, request_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [userId, c.id, entry.itemId, got.userItemId, price, input.free, got.isNew, roll, total, input.requestId],
    );
    await q.query('UPDATE users SET cases_opened = cases_opened + 1, paid_cases_opened = paid_cases_opened + $2 WHERE id = $1', [userId, input.free ? 0 : 1]);
    await addXp(q, userId, 10 + Math.floor(price / 500_000));
    await recompute(q, userId);
    return { userItemId: got.userItemId, itemId: entry.itemId, free: input.free, isNew: got.isNew };
  });
  await tryQualify(db, userId);
  return result;
}


/** Массовое открытие 2–6 платных кейсов одной транзакцией. */
export async function openCasesBulk(db: Db, userId: number, input: { caseId: number; count: number; requestIds: string[]; expectedPrice?: number }) {
  if (!Number.isInteger(input.count) || input.count < 2 || input.count > 6 || input.requestIds.length !== input.count) throw bad('Можно открыть от 2 до 6 кейсов');
  const cfg = await getConfig(db);
  const results = await db.tx(async (q) => {
    const { user } = await lockUser(q, userId);
    if (!user.character) throw bad('Сначала создай персонажа', 'not_registered');
    const [c] = await q.query('SELECT * FROM cases WHERE id = $1 AND enabled', [input.caseId]);
    if (!c) throw notFound('Кейс недоступен');
    if (input.expectedPrice !== undefined && input.expectedPrice !== c.price) throw conflict('Цена кейса изменилась, проверь её ещё раз', 'price_changed');
    if (c.slug === cfg.economy.freeCaseSlug) throw bad('Бесплатные кейсы открываются по одному');
    const pool = await casePool(q, c);
    if (!pool.length) throw conflict('В кейсе пока нет предметов', 'empty_case');
    const out = [];
    let openedCount = 0;
    for (const rid of input.requestIds) {
      const [done] = await q.query('SELECT * FROM openings WHERE user_id=$1 AND request_id=$2', [userId, rid]);
      if (done) { out.push({ userItemId: done.user_item_id, itemId: done.item_id, free: done.free, isNew: done.is_new }); continue; }
      const { entry, roll, total } = weightedPick(pool);
      openedCount++;
      await changeBalance(q, user, -c.price, 'case_open', { caseId: c.id, case: c.name, itemId: entry.itemId, bulk: input.count });
      const got = await grantItem(q, userId, entry.itemId, { source: 'case', label: `Кейс «${c.name}»`, caseId: c.id });
      await q.query(`INSERT INTO openings(user_id,case_id,item_id,user_item_id,price,free,is_new,roll,total_weight,request_id) VALUES($1,$2,$3,$4,$5,false,$6,$7,$8,$9)`,
        [userId,c.id,entry.itemId,got.userItemId,c.price,got.isNew,roll,total,rid]);
      await addXp(q,userId,10+Math.floor(c.price/500_000));
      out.push({ userItemId: got.userItemId, itemId: entry.itemId, free: false, isNew: got.isNew });
    }
    if (openedCount) await q.query('UPDATE users SET cases_opened=cases_opened+$2, paid_cases_opened=paid_cases_opened+$2 WHERE id=$1',[userId,openedCount]);
    await recompute(q,userId);
    return out;
  });
  await tryQualify(db,userId);
  return results;
}
