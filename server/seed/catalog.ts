/**
 * Каталог собирается из таблицы кейсов (server/seed/casino_cases_50.csv) скриптом scripts/gen-catalog.mjs.
 * Названия брендов и моделей реальные — права на товарные знаки и изображения за владельцем проекта.
 */
import { readFileSync } from 'node:fs';
import type { Category, Pattern, Rarity } from '../../shared/domain.ts';
import { UNIT } from '../../shared/domain.ts';

type Spec = [Category, Rarity, string, string, string, string, string, Pattern];

interface DataItem { slug: string; name: string; brand: string; category: Category; rarity: Rarity; baseValue: number; income: number; gender: 'female' | 'unisex'; assetStatus: 'pending' | 'ready'; imageUrl: null; art: { model: string; color: string; accent: string; pattern: Pattern; material: string } }
interface DataCase { slug: string; name: string; theme: string; group: string; description: string; sort: number; price: number; design: { from: string; to: string; ink: string; tag: string }; items: string[] }
const data = JSON.parse(readFileSync(new URL('./catalog.data.json', import.meta.url), 'utf8')) as { cases: DataCase[]; items: DataItem[] };

export const CASES = data.cases;
export const seedItems = () => data.items.map((i) => ({ ...i, baseValue: i.baseValue * UNIT, income: Math.round(i.income * UNIT), shopOnly: false }));

/** Фиксированные косметические товары за Telegram Stars — без случайности. */
export const SHOP = [
  { slug: 'founder-cap', stars: 50, title: 'Founder Cap', description: 'Фиксированный косметический предмет: кепка основателя.',
    item: ['head', 'epic', 'CAST', 'Founder Cap', 'cap', '#101012', '#d8ff3e', 'solid'] as Spec, income: 0.2 },
  { slug: 'founder-scarf', stars: 75, title: 'Signal Scarf', description: 'Фиксированный косметический предмет: сигнальный шарф.',
    item: ['accessory', 'epic', 'CAST', 'Signal Scarf', 'scarf', '#d8ff3e', '#101012', 'stripes'] as Spec, income: 0.2 },
  { slug: 'founder-shades', stars: 120, title: 'Night Shades', description: 'Фиксированный косметический предмет: ночные очки.',
    item: ['face', 'legendary', 'CAST', 'Night Shades', 'shades', '#0b0b0d', '#d8ff3e', 'metal'] as Spec, income: 0.3 },
];
