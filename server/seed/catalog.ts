/**
 * Стартовый каталог. Все бренды вымышленные: настоящие названия и дизайны требуют лицензии.
 * Формат строки: категория, редкость, бренд, название, модель, цвет, акцент, паттерн.
 */
import type { Category, Pattern, Rarity } from '../../shared/domain.ts';
import { UNIT } from '../../shared/domain.ts';

type Spec = [Category, Rarity, string, string, string, string, string, Pattern];

export const CASE_ITEMS: Record<string, Spec[]> = {
  '2k22': [
    ['top', 'common', 'BLNK', 'Oversize-футболка Blank', 'tee', '#e8e6df', '#15151a', 'solid'],
    ['legs', 'common', 'NOVA9', 'Широкие брюки Drift', 'wide', '#4a4d55', '#2c2e33', 'solid'],
    ['underwear', 'common', 'BLNK', 'Носки Daily', 'socks', '#f2f2f2', '#ff5a36', 'band'],
    ['head', 'common', 'MOSH', 'Шапка Basic Rib', 'beanie', '#26262b', '#55555e', 'stripes'],
    ['shoes', 'common', 'KICKR', 'Кеды Flat 01', 'sneakers', '#1d1d22', '#f4f4f0', 'solid'],
    ['top', 'uncommon', 'MOSH', 'Лонгслив Static', 'longsleeve', '#1b1b20', '#9dff57', 'band'],
    ['outer', 'uncommon', 'NOVA9', 'Zip-худи Cloud', 'hoodie', '#b9b4d8', '#6f68a8', 'solid'],
    ['accessory', 'uncommon', 'KICKR', 'Мини-сумка Pocket', 'bag', '#2f3b2f', '#c7ff4a', 'solid'],
    ['jewelry', 'rare', 'GLOSS', 'Цепь Candy Link', 'chain', '#d7dbe3', '#ff8ac2', 'metal'],
    ['legs', 'rare', 'NOVA9', 'Карго Parachute', 'cargo', '#7d8465', '#4b503c', 'solid'],
    ['shoes', 'epic', 'KICKR', 'Chunky Marshmallow', 'chunky', '#f1ece2', '#8fd3ff', 'solid'],
    ['accessory', 'epic', 'GLOSS', 'Наушники Bubble', 'headphones', '#ff9ccb', '#ffffff', 'solid'],
    ['outer', 'legendary', 'MOSH', 'Худи Thermal Flame', 'hoodie', '#121216', '#ff6a1f', 'fade'],
    ['face', 'mythic', 'GLOSS', 'Визор Hologram', 'visor', '#7df9ff', '#ff5fd2', 'fade'],
    ['shoes', 'archive', 'KICKR', 'Prototype Zero', 'chunky', '#d8ff3e', '#101012', 'stripes'],
  ],
  archive: [
    ['top', 'common', 'RETRO UNIT', 'Футболка Tour 2001', 'tee', '#3a3a40', '#c9c4b4', 'band'],
    ['underwear', 'common', 'RETRO UNIT', 'Гольфы Varsity', 'highsocks', '#e9e2cf', '#8e2f2f', 'stripes'],
    ['legs', 'common', 'VOID DEPT', 'Деним Washed 99', 'jeans', '#6f86a6', '#b9c8da', 'denim'],
    ['belt', 'common', 'VOID DEPT', 'Ремень Webbing', 'belt', '#3d4034', '#b8b8b8', 'solid'],
    ['face', 'uncommon', 'LUMEN', 'Очки Slim Oval', 'glasses', '#8a8f99', '#d5e8ff', 'metal'],
    ['top', 'uncommon', 'Y2K STUDIO', 'Топ Chrome Baby', 'tank', '#c6cbd6', '#7c86ff', 'fade'],
    ['head', 'uncommon', 'RETRO UNIT', 'Кепка Trucker 03', 'cap', '#8e2f2f', '#efe8d8', 'solid'],
    ['shoes', 'rare', 'VOID DEPT', 'Ботинки Moto', 'boots', '#2a211c', '#8c7762', 'solid'],
    ['belt', 'rare', 'Y2K STUDIO', 'Ремень Stud Row', 'studded', '#131315', '#dfe3ea', 'metal'],
    ['jewelry', 'rare', 'ORBIT', 'Серьги Hoop 98', 'earrings', '#d9b65c', '#fff1c2', 'metal'],
    ['outer', 'epic', 'VOID DEPT', 'Куртка Racer Leather', 'jacket', '#17171a', '#c8382f', 'band'],
    ['accessory', 'epic', 'ORBIT', 'Часы Digital 1999', 'watch', '#bfc3cb', '#53ffb0', 'metal'],
    ['legs', 'legendary', 'VOID DEPT', 'Cargo Bondage 2002', 'cargo', '#161619', '#9ea3ad', 'stripes'],
    ['face', 'mythic', 'LUMEN', 'Shield Mirror SS00', 'shades', '#c9d2e0', '#ffb43d', 'metal'],
    ['outer', 'archive', 'VOID DEPT', 'Пуховик Artisanal №0', 'puffer', '#e7e3d8', '#1a1a1d', 'camo'],
  ],
  casual: [
    ['top', 'common', 'FIELD', 'Футболка Everyday', 'tee', '#f3f1ea', '#c5c1b5', 'solid'],
    ['legs', 'common', 'FIELD', 'Джинсы Straight', 'jeans', '#3f5878', '#8ea6c4', 'denim'],
    ['shoes', 'common', 'PACE', 'Кроссовки Court', 'sneakers', '#eceae4', '#2f6b4f', 'solid'],
    ['underwear', 'common', 'FIELD', 'Боксеры Soft', 'briefs', '#3c4a63', '#e8e8e8', 'band'],
    ['belt', 'common', 'NORD', 'Ремень Classic', 'belt', '#5a3a22', '#caa66a', 'solid'],
    ['top', 'uncommon', 'NORD', 'Свитер Wool Crew', 'sweater', '#b9a58a', '#8d7a61', 'stripes'],
    ['legs', 'uncommon', 'FIELD', 'Шорты Chino', 'shorts', '#c9b48f', '#9b875f', 'solid'],
    ['head', 'uncommon', 'PACE', 'Панама Weekend', 'bucket', '#2e4a3d', '#d6d0bd', 'solid'],
    ['outer', 'rare', 'NORD', 'Харрингтон Dock', 'jacket', '#26354f', '#c4502f', 'solid'],
    ['accessory', 'rare', 'PACE', 'Рюкзак Commuter', 'backpack', '#3a3d42', '#ff7a45', 'solid'],
    ['top', 'epic', 'NORD', 'Свитер Fair Isle', 'sweater', '#7a2e2e', '#eadfc8', 'check'],
    ['face', 'epic', 'LUMEN', 'Оправа Tortoise', 'glasses', '#6b4423', '#f2d9a8', 'camo'],
    ['outer', 'legendary', 'NORD', 'Пальто Long Camel', 'coat', '#b58a56', '#6f4f2d', 'solid'],
    ['shoes', 'mythic', 'PACE', 'Marathon 1/100', 'sneakers', '#ff5436', '#101012', 'fade'],
    ['accessory', 'archive', 'NORD', 'Шарф Heritage Archive', 'scarf', '#14342b', '#d9b65c', 'check'],
  ],
  '2k17': [
    ['top', 'common', 'HYPE CO', 'Футболка Box Print', 'tee', '#131316', '#e33b3b', 'band'],
    ['legs', 'common', 'HYPE CO', 'Рваный деним Skinny', 'jeans', '#26272c', '#6b6d75', 'denim'],
    ['head', 'common', 'GRAILS', 'Кепка Dad Hat', 'cap', '#c8b89a', '#2b2b2f', 'solid'],
    ['underwear', 'common', 'HYPE CO', 'Носки Logo Stripe', 'highsocks', '#f5f5f5', '#e33b3b', 'stripes'],
    ['outer', 'uncommon', 'HYPE CO', 'Худи Oversize Red', 'hoodie', '#b92e34', '#f4f4f4', 'solid'],
    ['legs', 'uncommon', 'GRAILS', 'Широкие джинсы Skater', 'wide', '#86a0bd', '#c2d2e4', 'denim'],
    ['accessory', 'uncommon', 'HYPE CO', 'Поясная сумка Shoulder', 'bag', '#b92e34', '#ffffff', 'band'],
    ['shoes', 'rare', 'AIRFRAME', 'Кроссовки Boost Knit', 'sneakers', '#b8b9bd', '#ff7b2e', 'stripes'],
    ['outer', 'rare', 'GRAILS', 'Бомбер Olive MA', 'jacket', '#4c5236', '#ff7a1a', 'solid'],
    ['belt', 'epic', 'OFFSET LAB', 'Ремень Industrial', 'belt', '#ffd400', '#111111', 'stripes'],
    ['face', 'epic', 'GRAILS', 'Маска Camo Shark', 'mask', '#56633f', '#c9b27a', 'camo'],
    ['outer', 'legendary', 'OFFSET LAB', 'Ветровка Arrows', 'jacket', '#e9e9e4', '#101012', 'stripes'],
    ['shoes', 'mythic', 'AIRFRAME', 'Wave Runner OG', 'chunky', '#8d8f8a', '#ff8c2b', 'camo'],
    ['jewelry', 'mythic', 'OFFSET LAB', 'Подвеска Iced Cross', 'pendant', '#eef6ff', '#8fd8ff', 'metal'],
    ['outer', 'archive', 'HYPE CO', 'Пуховик Summit Gold', 'puffer', '#d9a520', '#141416', 'band'],
  ],
};

const TIER: Record<Rarity, { value: number; income: number }> = {
  common: { value: 300, income: 0.1 }, uncommon: { value: 700, income: 0.18 }, rare: { value: 1600, income: 0.3 },
  epic: { value: 4000, income: 0.55 }, legendary: { value: 11000, income: 1.0 }, mythic: { value: 30000, income: 2.0 },
  archive: { value: 90000, income: 4.0 },
};

/** Чем дороже кейс, тем дороже и доходнее его вещи. */
const CASE_SCALE: Record<string, { value: number; income: number }> = {
  '2k22': { value: 1, income: 1 }, archive: { value: 1.3, income: 1.3 }, casual: { value: 2.2, income: 1.8 }, '2k17': { value: 3.5, income: 2.6 },
};

export const CASES = [
  { slug: 'archive', name: 'АРХИВ', theme: 'Архивная одежда и эстетика Y2K', description: 'Винтаж, архивные коллекции, редкие аксессуары и ретро-обувь.', price: 1500, sort: 1,
    design: { from: '#c9d0da', to: '#4d5666', ink: '#0d0f14', tag: 'EST. 1999' } },
  { slug: '2k17', name: '2K17', theme: 'Мода 2017 года', description: 'Стритвир, худи, широкие джинсы, кроссовки и аксессуары той эпохи.', price: 5000, sort: 2,
    design: { from: '#ff4a3d', to: '#6d0f18', ink: '#fff4ee', tag: 'HYPE ERA' } },
  { slug: 'casual', name: 'CASUAL', theme: 'Повседневный стиль', description: 'Футболки, джинсы, свитера, куртки и кроссовки на каждый день.', price: 3000, sort: 3,
    design: { from: '#d8cbb0', to: '#6b5d45', ink: '#17130c', tag: 'EVERYDAY' } },
  { slug: '2k22', name: '2K22', theme: 'Подростковая мода 2022 года', description: 'Oversize, стритвир, широкие брюки, кофты и молодёжная обувь.', price: 1000, sort: 4,
    design: { from: '#b6a4ff', to: '#2c1f6e', ink: '#f5f2ff', tag: 'OVERSIZE' } },
];

const translit: Record<string, string> = Object.fromEntries('а:a б:b в:v г:g д:d е:e ё:e ж:zh з:z и:i й:y к:k л:l м:m н:n о:o п:p р:r с:s т:t у:u ф:f х:h ц:c ч:ch ш:sh щ:sch ъ: ы:y ь: э:e ю:yu я:ya'.split(' ').map((p) => p.split(':')));
const slugify = (s: string) => [...s.toLowerCase()].map((c) => translit[c] ?? c).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

const CATEGORY_FACTOR: Partial<Record<Category, number>> = { outer: 1.25, shoes: 1.15, underwear: 0.8, belt: 0.85 };

export const seedItems = () => Object.entries(CASE_ITEMS).flatMap(([caseSlug, list]) =>
  list.map(([category, rarity, brand, name, model, color, accent, pattern]) => ({
    caseSlug, slug: slugify(`${caseSlug} ${name}`), name, brand, category, rarity, shopOnly: false,
    baseValue: Math.round((TIER[rarity].value * CASE_SCALE[caseSlug]!.value * (CATEGORY_FACTOR[category] ?? 1)) / 10) * 10 * UNIT,
    income: Math.round(TIER[rarity].income * CASE_SCALE[caseSlug]!.income * (CATEGORY_FACTOR[category] ?? 1) * 100) * (UNIT / 100),
    art: { model, color, accent, pattern },
  })));

/** Фиксированные косметические товары за Telegram Stars — без случайности. */
export const SHOP = [
  { slug: 'founder-cap', stars: 50, title: 'Founder Cap', description: 'Фиксированный косметический предмет: кепка основателя.',
    item: ['head', 'epic', 'CAST', 'Founder Cap', 'cap', '#101012', '#d8ff3e', 'solid'] as Spec, income: 0.2 },
  { slug: 'founder-scarf', stars: 75, title: 'Signal Scarf', description: 'Фиксированный косметический предмет: сигнальный шарф.',
    item: ['accessory', 'epic', 'CAST', 'Signal Scarf', 'scarf', '#d8ff3e', '#101012', 'stripes'] as Spec, income: 0.2 },
  { slug: 'founder-shades', stars: 120, title: 'Night Shades', description: 'Фиксированный косметический предмет: ночные очки.',
    item: ['face', 'legendary', 'CAST', 'Night Shades', 'shades', '#0b0b0d', '#d8ff3e', 'metal'] as Spec, income: 0.3 },
];
