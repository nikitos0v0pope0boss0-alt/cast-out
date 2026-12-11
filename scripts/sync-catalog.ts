// Безопасное обновление каталога на живой базе (Neon/Render).
// Добавляет и обновляет кейсы и вещи по slug. Не трогает игроков, балансы, инвентарь, заказы и платежи.
// Старые кейсы и вещи скрываются, а не удаляются: на них ссылаются инвентари.
// Запуск: DATABASE_URL=... npm run catalog:sync   (сначала сделайте бэкап базы)
import { createDb } from '../server/db/index.ts';
import { loadEnv } from '../server/env.ts';
import { migrate } from '../server/db/migrate.ts';
import { CASES, seedItems } from '../server/seed/catalog.ts';
import { DEFAULT_CONFIG } from '../server/services/settings.ts';
import { UNIT } from '../shared/domain.ts';

const env = loadEnv();
const db = await createDb(env.databaseUrl);
await migrate(db);

const weights = Object.fromEntries(Object.entries(DEFAULT_CONFIG.rarities).map(([k, v]) => [k, v.defaultWeight]));
const items = seedItems();

await db.tx(async (q) => {
  await q.query('SELECT pg_advisory_xact_lock(727003)');
  // 1. Кейсы
  const caseIds = new Map<string, number>();
  for (const c of CASES) {
    const [row] = await q.query(
      `INSERT INTO cases (slug,name,theme,description,price,design,rarity_weights,sort,enabled)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true)
       ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, theme=EXCLUDED.theme, description=EXCLUDED.description,
         price=EXCLUDED.price, design=EXCLUDED.design, sort=EXCLUDED.sort, enabled=true
       RETURNING id`,
      [c.slug, c.name, c.theme, c.description, c.price * UNIT, JSON.stringify(c.design), JSON.stringify(weights), c.sort]);
    caseIds.set(c.slug, row!.id as number);
  }
  // 2. Вещи. У существующих меняем только метаданные и вид: редкость, базовую стоимость и доход не трогаем,
  // чтобы не менять ценность уже выпавших у игроков вещей. Статус фото (asset_status) тоже сохраняем.
  const itemIds = new Map<string, number>();
  for (const i of items) {
    const [row] = await q.query(
      `INSERT INTO items (slug,name,brand,category,rarity,base_value,income,art,shop_only,enabled,gender,asset_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,true,$9,'pending')
       ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, brand=EXCLUDED.brand, art=EXCLUDED.art,
         gender=EXCLUDED.gender, enabled=true
       WHERE items.shop_only = false
       RETURNING id`,
      [i.slug, i.name, i.brand, i.category, i.rarity, i.baseValue, i.income, JSON.stringify(i.art), i.gender]);
    if (row) itemIds.set(i.slug, row.id as number);
  }
  // 3. Состав кейсов: вещь может быть в нескольких кейсах
  for (const c of CASES) {
    for (const slug of c.items) {
      const itemId = itemIds.get(slug);
      if (!itemId) continue;
      await q.query('INSERT INTO case_items (case_id, item_id) SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM case_items WHERE case_id=$1 AND item_id=$2)', [caseIds.get(c.slug), itemId]);
    }
  }
  // 4. Старое скрываем
  await q.query('UPDATE cases SET enabled = false WHERE NOT (slug = ANY($1))', [CASES.map((c) => c.slug)]);
  await q.query('UPDATE items SET enabled = false WHERE shop_only = false AND NOT (slug = ANY($1))', [items.map((i) => i.slug)]);
  // 5. Бесплатный кейс для новых игроков: со старого скрытого 2k22 на новый
  await q.query(`UPDATE settings SET value = jsonb_set(value, '{economy,freeCaseSlug}', '"c25"') WHERE key = 'game' AND value->'economy'->>'freeCaseSlug' = '2k22'`);
});

await db.close();
console.log(`Каталог обновлён: ${CASES.length} кейсов, ${items.length} вещей. Игроки не затронуты.`);
