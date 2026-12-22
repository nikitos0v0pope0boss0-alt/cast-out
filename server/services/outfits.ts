import { CATEGORIES, type Category, type Slots } from '../../shared/domain.ts';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, notFound } from '../lib/util.ts';
import { changeBalance, lockUser, recompute, removeItem } from './account.ts';
import { getConfig } from './settings.ts';

const cleanName = (name: string) => {
  const n = name.trim().slice(0, 32);
  if (!n) throw bad('Дай образу название');
  return n;
};

async function ownOutfit(q: Queryable, userId: number, id: number) {
  const [o] = await q.query('SELECT * FROM outfits WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!o) throw notFound('Образ не найден');
  return o;
}

/** Проверяет, что каждая вещь принадлежит игроку и стоит в слоте своей категории. */
async function validateSlots(q: Queryable, userId: number, slots: Record<string, number>): Promise<Slots> {
  const out: Slots = {};
  for (const [cat, id] of Object.entries(slots)) {
    if (!CATEGORIES.includes(cat as Category)) throw bad('Неизвестная категория');
    const [row] = await q.query('SELECT i.category FROM user_items ui JOIN items i ON i.id = ui.item_id WHERE ui.id = $1 AND ui.user_id = $2', [id, userId]);
    if (!row) throw notFound('Этой вещи нет в инвентаре');
    if (row.category !== cat) throw bad('Вещь не подходит для этого слота');
    out[cat as Category] = id;
  }
  return out;
}

/** Все изменения образов: сначала начисляется доход по старому составу, потом пересчитывается ставка. */
function mutate<T>(db: Db, userId: number, fn: (q: Queryable, user: Record<string, any>) => Promise<T>) {
  return db.tx(async (q) => {
    const { user } = await lockUser(q, userId);
    if (!user.character) throw bad('Сначала создай персонажа', 'not_registered');
    const result = await fn(q, user);
    await recompute(q, userId);
    return result;
  });
}

export const createOutfit = (db: Db, userId: number, name: string, slots: Record<string, number>) =>
  mutate(db, userId, async (q) => {
    const cfg = await getConfig(q);
    const [n] = await q.query('SELECT COUNT(*) AS n FROM outfits WHERE user_id = $1', [userId]);
    if (n!.n >= cfg.economy.maxOutfits) throw conflict(`Можно хранить не больше ${cfg.economy.maxOutfits} образов`, 'outfit_limit');
    const [o] = await q.query('INSERT INTO outfits (user_id, name, slots) VALUES ($1,$2,$3) RETURNING id',
      [userId, cleanName(name), JSON.stringify(await validateSlots(q, userId, slots))]);
    return { id: o!.id as number };
  });

export const updateOutfit = (db: Db, userId: number, id: number, patch: { name?: string; slots?: Record<string, number> }) =>
  mutate(db, userId, async (q) => {
    const o = await ownOutfit(q, userId, id);
    const slots = patch.slots ? await validateSlots(q, userId, patch.slots) : o.slots;
    await q.query('UPDATE outfits SET name = $2, slots = $3 WHERE id = $1', [id, patch.name === undefined ? o.name : cleanName(patch.name), JSON.stringify(slots)]);
  });

export const activateOutfit = (db: Db, userId: number, id: number) =>
  mutate(db, userId, async (q) => {
    await ownOutfit(q, userId, id);
    await q.query('UPDATE users SET active_outfit_id = $2 WHERE id = $1', [userId, id]);
  });

export const deleteOutfit = (db: Db, userId: number, id: number) =>
  mutate(db, userId, async (q, user) => {
    await ownOutfit(q, userId, id);
    if (user.active_outfit_id === id) throw conflict('Нельзя удалить активный образ — сначала включи другой', 'outfit_active');
    await q.query('DELETE FROM outfits WHERE id = $1', [id]);
  });

/** Надеть (userItemId) или снять (null) вещь в активном образе. */
export const equip = (db: Db, userId: number, category: Category, userItemId: number | null) =>
  mutate(db, userId, async (q, user) => {
    const o = await ownOutfit(q, userId, user.active_outfit_id);
    if (userItemId !== null) {
      const [owned] = await q.query('SELECT id FROM user_items WHERE id=$1 AND user_id=$2 FOR UPDATE', [userItemId,userId]);
      if (!owned) throw notFound('Этой вещи нет в инвентаре');
      const [locked] = await q.query("SELECT 1 FROM game_room_players p JOIN game_rooms r ON r.id=p.room_id WHERE r.status IN ('waiting','playing') AND p.user_item_id=$1 LIMIT 1", [userItemId]);
      if (locked) throw conflict('Эта вещь выставлена в комнате и временно недоступна', 'room_locked');
    }
    const slots: Record<string, number> = { ...o.slots };
    if (userItemId === null) delete slots[category]; else slots[category] = userItemId;
    await q.query('UPDATE outfits SET slots = $2 WHERE id = $1', [o.id, JSON.stringify(await validateSlots(q, userId, slots))]);
  });

export const sellItem = (db: Db, userId: number, userItemId: number) =>
  mutate(db, userId, async (q, user) => {
    const cfg = await getConfig(q);
    const [row] = await q.query(
      'SELECT ui.bound, i.name, i.base_value FROM user_items ui JOIN items i ON i.id = ui.item_id WHERE ui.id = $1 AND ui.user_id = $2', [userItemId, userId]);
    if (!row) throw notFound('Этой вещи нет в инвентаре');
    if (row.bound) throw conflict('Купленные за Stars вещи нельзя продавать', 'bound');
    await q.query('SELECT id FROM user_items WHERE id=$1 AND user_id=$2 FOR UPDATE', [userItemId,userId]);
    const [locked] = await q.query("SELECT 1 FROM game_room_players p JOIN game_rooms r ON r.id=p.room_id WHERE r.status IN ('waiting','playing') AND p.user_item_id=$1 LIMIT 1", [userItemId]);
    if (locked) throw conflict('Эта вещь выставлена в комнате и временно недоступна', 'room_locked');
    const amount = Math.floor(row.base_value * cfg.economy.sellRate);
    await removeItem(q, userId, userItemId);
    await changeBalance(q, user, amount, 'sell', { item: row.name });
    return { amount };
  });
