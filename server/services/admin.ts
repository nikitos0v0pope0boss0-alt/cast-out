import { mkdir, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { z } from 'zod';
import { ART_MODELS, CATEGORIES, MATERIALS, PATTERNS, RARITIES } from '../../shared/domain.ts';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, notFound } from '../lib/util.ts';
import { changeBalance, grantItem, lockUser, recompute, removeItem } from './account.ts';
import { toItem } from './catalog.ts';

const hex = z.string().regex(/^#[0-9a-f]{6}$/i, 'Цвет в формате #rrggbb');
const slug = z.string().regex(/^[a-z0-9-]{2,40}$/, 'slug: a-z, 0-9 и дефис');
const money = z.number().int().min(0).max(1e13);

export const itemSchema = z.object({
  slug, name: z.string().trim().min(2).max(60), brand: z.string().trim().min(1).max(40),
  category: z.enum(CATEGORIES), rarity: z.enum(RARITIES), baseValue: money.positive(), income: money,
  art: z.object({ model: z.string(), color: hex, accent: hex, pattern: z.enum(PATTERNS), material: z.enum(MATERIALS).optional() }),
  enabled: z.boolean().default(true), shopOnly: z.boolean().default(false),
}).refine((i) => ART_MODELS[i.category].includes(i.art.model), { message: 'Модель не подходит категории', path: ['art', 'model'] });

export const caseSchema = z.object({
  slug, name: z.string().trim().min(1).max(40), theme: z.string().trim().min(1).max(80), description: z.string().max(300).default(''),
  price: money.positive(), design: z.object({ from: hex, to: hex, ink: hex, tag: z.string().max(16) }),
  rarityWeights: z.record(z.enum(RARITIES), z.number().int().min(0).max(1e9)),
  items: z.array(z.object({ itemId: z.number().int(), weight: z.number().int().min(1).max(1e6) })).max(500),
  enabled: z.boolean().default(true), sort: z.number().int().default(0),
});

export const eventSchema = z.object({
  title: z.string().trim().min(2).max(60), description: z.string().max(200).default(''),
  type: z.enum(['income_multiplier', 'gift']), multiplier: z.number().min(1).max(10).default(1), reward: money.default(0),
  startsAt: z.coerce.date(), endsAt: z.coerce.date(),
}).refine((e) => e.endsAt > e.startsAt, 'Конец должен быть позже начала');

export const log = (q: Queryable, action: string, meta: object) => q.query('INSERT INTO admin_log (action, meta) VALUES ($1,$2)', [action, JSON.stringify(meta)]);

const unique = (e: unknown) => ((e as { code?: string }).code === '23505' ? conflict('Такой slug уже есть') : e);

async function holders(q: Queryable, itemId: number): Promise<number[]> {
  return (await q.query('SELECT DISTINCT user_id FROM user_items WHERE item_id = $1 ORDER BY user_id', [itemId])).map((r) => r.user_id);
}

export async function saveItem(db: Db, id: number | null, input: unknown) {
  const i = itemSchema.parse(input);
  const values = [i.slug, i.name, i.brand, i.category, i.rarity, i.baseValue, i.income, JSON.stringify(i.art), i.enabled, i.shopOnly];
  try {
    return await db.tx(async (q) => {
      if (id === null) {
        const [row] = await q.query(
          `INSERT INTO items (slug,name,brand,category,rarity,base_value,income,art,enabled,shop_only) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, values);
        await log(q, 'item_create', { id: row!.id });
        return toItem(row!);
      }
      const [old] = await q.query('SELECT category FROM items WHERE id = $1 FOR UPDATE', [id]);
      if (!old) throw notFound('Предмет не найден');
      const users = await holders(q, id);
      if (old.category !== i.category && users.length) throw conflict('Нельзя менять категорию: предмет уже есть у игроков');
      // Сначала всем владельцам начисляется доход по старым цифрам, потом меняются характеристики.
      for (const u of users) await lockUser(q, u, { allowBanned: true });
      const [row] = await q.query(
        `UPDATE items SET slug=$1,name=$2,brand=$3,category=$4,rarity=$5,base_value=$6,income=$7,art=$8,enabled=$9,shop_only=$10 WHERE id=$11 RETURNING *`, [...values, id]);
      for (const u of users) await recompute(q, u);
      await log(q, 'item_update', { id });
      return toItem(row!);
    });
  } catch (e) { throw unique(e); }
}

/** Предмет, который уже есть у игроков или участвует в истории, не стирается, а выключается. */
export async function deleteItem(db: Db, id: number) {
  return db.tx(async (q) => {
    const [used] = await q.query(
      `SELECT EXISTS(SELECT 1 FROM user_items WHERE item_id=$1) OR EXISTS(SELECT 1 FROM openings WHERE item_id=$1)
        OR EXISTS(SELECT 1 FROM products WHERE item_id=$1) AS used`, [id]);
    if (used!.used) {
      await q.query('UPDATE items SET enabled = false WHERE id = $1', [id]);
      await log(q, 'item_disable', { id });
      return { deleted: false, disabled: true };
    }
    const r = await q.query('DELETE FROM items WHERE id = $1 RETURNING id', [id]);
    if (!r.length) throw notFound('Предмет не найден');
    await log(q, 'item_delete', { id });
    return { deleted: true, disabled: false };
  });
}

const SIGNATURES: [string, (b: Buffer) => boolean][] = [
  ['png', (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))],
  ['jpg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['webp', (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP'],
];

/** Своё изображение предмета: только PNG/JPEG/WebP до 1.5 МБ, тип проверяется по содержимому. */
export async function uploadImage(db: Db, uploadsDir: string, id: number, dataBase64: string | null) {
  let url: string | null = null;
  if (dataBase64 !== null) {
    const buf = Buffer.from(dataBase64.replace(/^data:[^,]+,/, ''), 'base64');
    if (buf.length === 0 || buf.length > 1_500_000) throw bad('Файл должен быть до 1.5 МБ');
    const ext = SIGNATURES.find(([, test]) => test(buf))?.[0];
    if (!ext) throw bad('Поддерживаются только PNG, JPEG и WebP');
    await mkdir(uploadsDir, { recursive: true });
    const name = `item-${id}-${randomBytes(6).toString('hex')}.${ext}`;
    await writeFile(resolve(uploadsDir, name), buf);
    url = `/uploads/${name}`;
  }
  const r = await db.query('UPDATE items SET image_url = $2 WHERE id = $1 RETURNING id', [id, url]);
  if (!r.length) throw notFound('Предмет не найден');
  await log(db, 'item_image', { id, url });
  return { imageUrl: url };
}

export async function saveCase(db: Db, id: number | null, input: unknown) {
  const c = caseSchema.parse(input);
  if (!Object.values(c.rarityWeights).some((w) => w > 0)) throw bad('Задай вес хотя бы одной редкости');
  const values = [c.slug, c.name, c.theme, c.description, c.price, JSON.stringify(c.design), JSON.stringify(c.rarityWeights), c.enabled, c.sort];
  try {
    return await db.tx(async (q) => {
      const [row] = id === null
        ? await q.query('INSERT INTO cases (slug,name,theme,description,price,design,rarity_weights,enabled,sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id', values)
        : await q.query('UPDATE cases SET slug=$1,name=$2,theme=$3,description=$4,price=$5,design=$6,rarity_weights=$7,enabled=$8,sort=$9 WHERE id=$10 RETURNING id', [...values, id]);
      if (!row) throw notFound('Кейс не найден');
      await q.query('DELETE FROM case_items WHERE case_id = $1', [row.id]);
      for (const it of c.items) await q.query('INSERT INTO case_items (case_id, item_id, weight) VALUES ($1,$2,$3)', [row.id, it.itemId, it.weight]);
      await log(q, id === null ? 'case_create' : 'case_update', { id: row.id, price: c.price });
      return { id: row.id as number };
    });
  } catch (e) { throw unique(e); }
}

export async function listCases(q: Queryable) {
  const cases = await q.query('SELECT * FROM cases ORDER BY sort, id');
  const links = await q.query('SELECT * FROM case_items ORDER BY item_id');
  return cases.map((c) => ({
    id: c.id, slug: c.slug, name: c.name, theme: c.theme, description: c.description, price: c.price, design: c.design,
    rarityWeights: c.rarity_weights, enabled: c.enabled, sort: c.sort,
    items: links.filter((l) => l.case_id === c.id).map((l) => ({ itemId: l.item_id, weight: l.weight })),
  }));
}

export async function listPlayers(q: Queryable, search: string) {
  const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  return q.query(
    `SELECT id, tg_id, tg_username, nickname, balance, income_rate, items_count, cases_opened, banned, ban_reason, created_at, last_seen
     FROM users WHERE $1 = '%%' OR nickname ILIKE $1 OR tg_username ILIKE $1 OR tg_id::text ILIKE $1 ORDER BY id DESC LIMIT 100`, [like]);
}

export async function playerDetail(q: Queryable, id: number) {
  const [player] = await q.query('SELECT * FROM users WHERE id = $1', [id]);
  if (!player) throw notFound('Игрок не найден');
  const inventory = await q.query('SELECT ui.id, ui.source_label, ui.bound, i.name, i.rarity FROM user_items ui JOIN items i ON i.id = ui.item_id WHERE ui.user_id = $1 ORDER BY ui.id DESC LIMIT 200', [id]);
  const referrals = await q.query('SELECT r.status, r.reason, u.nickname FROM referrals r JOIN users u ON u.id = r.referee_id WHERE r.referrer_id = $1', [id]);
  return { player, inventory, referrals };
}

export async function transactions(q: Queryable, userId: number | null) {
  return q.query(
    `SELECT t.*, u.nickname FROM transactions t JOIN users u ON u.id = t.user_id
     WHERE $1::int IS NULL OR t.user_id = $1 ORDER BY t.id DESC LIMIT 200`, [userId]);
}

export async function paymentsList(q: Queryable) {
  return q.query('SELECT pm.*, p.title, u.nickname FROM payments pm JOIN products p ON p.id = pm.product_id JOIN users u ON u.id = pm.user_id ORDER BY pm.created_at DESC LIMIT 200');
}

export async function grant(db: Db, userId: number, input: { lave?: number; itemId?: number; freeCases?: number }) {
  await db.tx(async (q) => {
    const { user } = await lockUser(q, userId, { allowBanned: true });
    if (input.lave) await changeBalance(q, user, input.lave, 'admin_grant');
    if (input.freeCases) await q.query('UPDATE users SET free_cases = GREATEST(0, free_cases + $2) WHERE id = $1', [userId, input.freeCases]);
    if (input.itemId) await grantItem(q, userId, input.itemId, { source: 'admin', label: 'Награда от команды' });
    await recompute(q, userId);
    await log(q, 'grant', { userId, ...input });
  });
}

export async function revokeItem(db: Db, userId: number, userItemId: number) {
  await db.tx(async (q) => {
    await lockUser(q, userId, { allowBanned: true });
    await removeItem(q, userId, userItemId);
    await recompute(q, userId);
    await log(q, 'revoke_item', { userId, userItemId });
  });
}

export async function setBan(db: Db, userId: number, banned: boolean, reason: string) {
  await db.tx(async (q) => {
    await lockUser(q, userId, { allowBanned: true });
    await q.query('UPDATE users SET banned = $2, ban_reason = $3 WHERE id = $1', [userId, banned, banned ? reason.slice(0, 200) : null]);
    await log(q, banned ? 'ban' : 'unban', { userId, reason });
  });
}

export async function listEventsAdmin(q: Queryable) {
  return q.query('SELECT * FROM events ORDER BY id DESC LIMIT 100');
}

/** События не редактируются задним числом: можно создать будущее/текущее или досрочно завершить. */
export async function createEvent(db: Db, input: unknown) {
  const e = eventSchema.parse(input);
  const [row] = await db.query(
    `INSERT INTO events (title, description, type, multiplier_pct, reward, starts_at, ends_at)
     SELECT $1,$2,$3,$4,$5, GREATEST($6::timestamptz, now()), $7::timestamptz WHERE $7::timestamptz > now() RETURNING id`,
    [e.title, e.description, e.type, Math.round(e.multiplier * 100), e.reward, e.startsAt.toISOString(), e.endsAt.toISOString()]);
  if (!row) throw bad('Событие должно заканчиваться в будущем');
  await log(db, 'event_create', { id: row.id });
  return { id: row.id as number };
}

export async function endEvent(db: Db, id: number) {
  const r = await db.query('UPDATE events SET ends_at = GREATEST(now(), starts_at), starts_at = LEAST(starts_at, now()) WHERE id = $1 AND ends_at > now() RETURNING id', [id]);
  if (!r.length) throw notFound('Активное событие не найдено');
  await log(db, 'event_end', { id });
}

export async function stats(q: Queryable) {
  const [s] = await q.query(`SELECT
    (SELECT COUNT(*) FROM users WHERE character IS NOT NULL) AS players,
    (SELECT COUNT(*) FROM users WHERE last_seen > now() - interval '1 day') AS active_day,
    (SELECT COUNT(*) FROM openings) AS openings,
    (SELECT COUNT(*) FROM upgrades) AS upgrades,
    (SELECT COALESCE(SUM(balance),0) FROM users) AS supply,
    (SELECT COALESCE(SUM(stars),0) FROM payments WHERE status='paid' AND mode='live') AS stars`);
  return s;
}
