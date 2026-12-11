import { RARITIES, type Catalog, type ItemDef, type Rarity } from '../../shared/domain.ts';
import type { Queryable, Row } from '../db/index.ts';
import { getConfig } from './settings.ts';

export const toItem = (r: Row): ItemDef => ({
  id: r.id, slug: r.slug, name: r.name, brand: r.brand, category: r.category, rarity: r.rarity,
  baseValue: r.base_value, income: r.income, art: r.art, imageUrl: r.image_url,
  gender: r.gender === 'female' ? 'female' : 'unisex', assetStatus: r.asset_status === 'ready' ? 'ready' : 'pending',
});

export interface DropEntry { itemId: number; rarity: Rarity; weight: number }

const SCALE = 1_000_000;

/**
 * Пул выпадения кейса в целых весах (сумма ≈ 1 000 000 × …):
 * сначала вес редкости из настроек кейса, затем деление внутри редкости по весам предметов.
 * Одна и та же функция используется для показа шансов и для самого розыгрыша.
 */
export function buildPool(rarityWeights: Partial<Record<Rarity, number>>, rows: { item_id: number; rarity: Rarity; weight: number }[]): DropEntry[] {
  const active = RARITIES.filter((r) => (rarityWeights[r] ?? 0) > 0 && rows.some((x) => x.rarity === r));
  const totalRarity = active.reduce((s, r) => s + rarityWeights[r]!, 0);
  const pool: DropEntry[] = [];
  for (const r of active) {
    const group = rows.filter((x) => x.rarity === r);
    const groupWeight = group.reduce((s, x) => s + x.weight, 0);
    for (const x of group) {
      const w = Math.max(1, Math.round((rarityWeights[r]! / totalRarity) * (x.weight / groupWeight) * SCALE));
      pool.push({ itemId: x.item_id, rarity: r, weight: w });
    }
  }
  return pool;
}

export async function casePool(q: Queryable, caseRow: Row): Promise<DropEntry[]> {
  const rows = await q.query<{ item_id: number; rarity: Rarity; weight: number }>(
    `SELECT ci.item_id, i.rarity, ci.weight FROM case_items ci JOIN items i ON i.id = ci.item_id
     WHERE ci.case_id = $1 AND i.enabled AND NOT i.shop_only ORDER BY ci.item_id`,
    [caseRow.id],
  );
  return buildPool(caseRow.rarity_weights, rows);
}

export async function getCatalog(q: Queryable): Promise<Catalog> {
  const cfg = await getConfig(q);
  const items = await q.query('SELECT * FROM items ORDER BY id');
  const cases = await q.query('SELECT * FROM cases WHERE enabled ORDER BY sort, id');
  const out: Catalog['cases'] = [];
  for (const c of cases) {
    const pool = await casePool(q, c);
    const total = pool.reduce((s, e) => s + e.weight, 0);
    const rarityChances: Partial<Record<Rarity, number>> = {};
    for (const e of pool) rarityChances[e.rarity] = (rarityChances[e.rarity] ?? 0) + e.weight / total;
    out.push({
      id: c.id, slug: c.slug, name: c.name, theme: c.theme, description: c.description, price: c.price, design: c.design,
      drops: pool.map((e) => ({ itemId: e.itemId, chance: e.weight / total })), rarityChances,
    });
  }
  return {
    rarities: cfg.rarities, items: items.map(toItem), cases: out,
    upgrade: cfg.upgrade, sellRate: cfg.economy.sellRate, maxOutfits: cfg.economy.maxOutfits, freeCaseSlug: cfg.economy.freeCaseSlug,
  };
}
