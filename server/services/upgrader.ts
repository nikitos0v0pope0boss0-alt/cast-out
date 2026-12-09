import { randomInt } from 'node:crypto';
import type { UpgradeQuote, UpgradeResult } from '../../shared/domain.ts';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, notFound } from '../lib/util.ts';
import { quoteChance, PPM } from '../../shared/upgrade.ts';
import { addTransaction, addXp, changeBalance, grantItem, lockUser, recompute, removeItem } from './account.ts';
import { getConfig } from './settings.ts';

async function loadPair(q: Queryable, userId: number, userItemId: number, targetItemId: number) {
  const [input] = await q.query(
    'SELECT ui.bound, i.id AS item_id, i.name, i.base_value FROM user_items ui JOIN items i ON i.id = ui.item_id WHERE ui.id = $1 AND ui.user_id = $2',
    [userItemId, userId]);
  if (!input) throw notFound('Этой вещи нет в инвентаре');
  if (input.bound) throw conflict('Купленные за Stars вещи не участвуют в апгрейде', 'bound');
  const [target] = await q.query('SELECT * FROM items WHERE id = $1 AND enabled AND NOT shop_only', [targetItemId]);
  if (!target) throw notFound('Цель недоступна');
  return { input, target };
}

async function makeQuote(q: Queryable, userId: number, userItemId: number, targetItemId: number, stake: number) {
  const cfg = await getConfig(q);
  const pair = await loadPair(q, userId, userItemId, targetItemId);
  const res = quoteChance(cfg.upgrade, pair.input.base_value, pair.target.base_value, stake);
  if ('error' in res) throw bad(res.error, 'bad_upgrade');
  return { ...pair, cfg, ppm: res.ppm };
}

export async function quote(db: Db, userId: number, userItemId: number, targetItemId: number, stake: number): Promise<UpgradeQuote> {
  const r = await makeQuote(db, userId, userItemId, targetItemId, stake);
  return { chance: r.ppm / PPM, stake, inputValue: r.input.base_value, targetValue: r.target.base_value };
}

export async function upgrade(
  db: Db, userId: number,
  input: { userItemId: number; targetItemId: number; stake: number; expectedChance: number; requestId: string },
): Promise<UpgradeResult> {
  return db.tx(async (q) => {
    const { user } = await lockUser(q, userId);
    const [done] = await q.query('SELECT * FROM upgrades WHERE user_id = $1 AND request_id = $2', [userId, input.requestId]);
    if (done) return { success: done.success, chance: done.chance / PPM, roll: done.roll / PPM, newUserItemId: done.new_user_item_id, refund: done.refund };

    const r = await makeQuote(q, userId, input.userItemId, input.targetItemId, input.stake);
    // Игрок подтверждал конкретный шанс: если настройки изменились — отменяем.
    if (Math.abs(r.ppm / PPM - input.expectedChance) > 1e-6) throw conflict('Шанс изменился, подтверди ещё раз', 'chance_changed');

    if (input.stake > 0) await changeBalance(q, user, -input.stake, 'upgrade_stake', { target: r.target.name });
    const roll = randomInt(PPM);
    const success = roll < r.ppm;
    await removeItem(q, userId, input.userItemId);
    let newUserItemId: number | null = null;
    let refund = 0;
    if (success) {
      newUserItemId = (await grantItem(q, userId, r.target.id, { source: 'upgrade', label: 'Апгрейдер' })).userItemId;
    } else {
      refund = Math.floor(r.input.base_value * r.cfg.upgrade.failureRefundPct);
      if (refund > 0) await changeBalance(q, user, refund, 'upgrade_refund', { item: r.input.name });
    }
    await addTransaction(q, userId, success ? 'upgrade_win' : 'upgrade_loss', 0, { input: r.input.name, target: r.target.name, chance: r.ppm / PPM });
    await q.query(
      `INSERT INTO upgrades (user_id, input_item_id, target_item_id, stake, chance, roll, success, new_user_item_id, refund, request_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [userId, r.input.item_id, r.target.id, input.stake, r.ppm, roll, success, newUserItemId, refund, input.requestId]);
    await addXp(q, userId, 5);
    await recompute(q, userId);
    return { success, chance: r.ppm / PPM, roll: roll / PPM, newUserItemId, refund };
  });
}
