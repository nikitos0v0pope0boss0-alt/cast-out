import { UNIT } from '../../shared/domain.ts';
import type { Db } from '../db/index.ts';
import { DEFAULT_CONFIG } from '../services/settings.ts';
import { CASES, SHOP, seedItems } from './catalog.ts';

/** Наполняет пустую базу один раз; дальше всё редактируется из админки. */
export async function seed(db: Db) {
  await db.tx(async (q) => {
    await q.query('SELECT pg_advisory_xact_lock(727002)');
    const [done] = await q.query("SELECT 1 FROM settings WHERE key = 'seeded'");
    if (done) return;
    await q.query("INSERT INTO settings (key, value) VALUES ('game', $1) ON CONFLICT DO NOTHING", [JSON.stringify(DEFAULT_CONFIG)]);

    const weights = Object.fromEntries(Object.entries(DEFAULT_CONFIG.rarities).map(([k, v]) => [k, v.defaultWeight]));
    const caseIds = new Map<string, number>();
    for (const c of CASES) {
      const [row] = await q.query(
        'INSERT INTO cases (slug,name,theme,description,price,design,rarity_weights,sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
        [c.slug, c.name, c.theme, c.description, c.price * UNIT, JSON.stringify(c.design), JSON.stringify(weights), c.sort]);
      caseIds.set(c.slug, row!.id);
    }
    const insert = async (i: { slug: string; name: string; brand: string; category: string; rarity: string; baseValue: number; income: number; art: object; shopOnly: boolean }) =>
      (await q.query('INSERT INTO items (slug,name,brand,category,rarity,base_value,income,art,shop_only) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
        [i.slug, i.name, i.brand, i.category, i.rarity, i.baseValue, i.income, JSON.stringify(i.art), i.shopOnly]))[0]!.id as number;
    for (const i of seedItems()) {
      const itemId = await insert(i);
      await q.query('INSERT INTO case_items (case_id, item_id) VALUES ($1,$2)', [caseIds.get(i.caseSlug), itemId]);
    }
    for (const p of SHOP) {
      const [category, rarity, brand, name, model, color, accent, pattern] = p.item;
      const itemId = await insert({ slug: p.slug, name, brand, category, rarity, baseValue: 1000 * UNIT, income: p.income * UNIT, art: { model, color, accent, pattern }, shopOnly: true });
      await q.query('INSERT INTO products (slug,title,description,stars,item_id) VALUES ($1,$2,$3,$4,$5)', [p.slug, p.title, p.description, p.stars, itemId]);
    }
    await q.query("INSERT INTO settings (key, value) VALUES ('seeded', 'true')");
  });
}
