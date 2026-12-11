// Генератор каталога: CSV -> server/seed/catalog.data.json. Запуск: npm run catalog
// Источники: server/seed/catalog_cases.csv (50 кейсов) и server/seed/catalog_items.csv (предметы, пол, тип).
import { readFileSync, writeFileSync } from 'node:fs';

const readRows = (name) => {
  const [head, ...lines] = readFileSync(new URL('../server/seed/' + name, import.meta.url), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const keys = head.split(';');
  return lines.map((l) => { const v = l.split(';'); return Object.fromEntries(keys.map((k, i) => [k, (v[i] ?? '').trim()])); });
};

const BRANDS = ['New Balance', 'Under Armour', 'Tommy Hilfiger', 'C.P. Company', 'Stone Island', 'Max Maskov', 'Puma', 'Converse', 'Vans', 'Champion', 'FILA', 'Adidas', 'Jordan', 'ASICS', 'Salomon', 'Mizuno', 'Thrasher', 'Burberry', 'Y-3', 'Nike'];
const translit = Object.fromEntries('а:a б:b в:v г:g д:d е:e ё:e ж:zh з:z и:i й:y к:k л:l м:m н:n о:o п:p р:r с:s т:t у:u ф:f х:h ц:c ч:ch ш:sh щ:sch ъ: ы:y ь: э:e ю:yu я:ya'.split(' ').map((p) => p.split(':')));
const slugify = (s) => [...s.toLowerCase()].map((c) => translit[c] ?? c).join('').replace(/ü/g, 'u').replace(/ç/g, 'c').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const has = (s, re) => re.test(s);

function parse(full) {
  if (full.startsWith('CDG PLAY ')) return { brand: 'Converse', name: full };
  const brand = BRANDS.find((b) => full.startsWith(b + ' '));
  if (!brand) throw new Error('brand? ' + full);
  let rest = full.slice(brand.length + 1);
  if (brand === 'Jordan' && /^\d/.test(rest)) rest = 'Air Jordan ' + rest;
  else if (brand === 'Jordan' && /^Air Jordan/.test(rest)) { /* ok */ }
  else if (/^x\s/i.test(rest)) rest = `${brand} ${rest}`;
  else if (rest.toLowerCase().startsWith(brand.toLowerCase() + ' ')) { const r = rest.slice(brand.length + 1); if (/[a-zа-я]/i.test(r)) rest = r; }
  return { brand, name: rest };
}

function category(n) {
  if (has(n, /beanie|\bcap\b/i)) return 'head';
  if (has(n, /scarf/i)) return 'accessory';
  if (has(n, /hoodie|jacket|trench|coat|windbreaker/i)) return 'outer';
  if (has(n, /\btee\b|polo|crewneck|sweatshirt|track top/i)) return 'top';
  if (has(n, /jeans|joggers|shorts|pants|sweatpants|leggings/i)) return 'legs';
  return 'shoes';
}

function model(cat, n) {
  switch (cat) {
    case 'head': return /beanie/i.test(n) ? 'beanie' : 'cap';
    case 'accessory': return 'scarf';
    case 'outer': return /trench|coat/i.test(n) ? 'coat' : /hoodie/i.test(n) ? 'hoodie' : /unstoppable|ski|puffer/i.test(n) ? 'puffer' : 'jacket';
    case 'top': return /crewneck|sweatshirt/i.test(n) ? 'sweater' : /track top/i.test(n) ? 'longsleeve' : 'tee';
    case 'legs': return /shorts/i.test(n) ? 'shorts' : /jeans|leggings/i.test(n) ? 'jeans' : 'wide';
    default:
      if (/quest|shelter|cross hike|advanced skin|chukka|odyssey|speedcross|snowcross|mujin|morelia|daichi|x ultra|xa pro|xa alpine|xt-4|quest 4d/i.test(n)) return 'boots';
      if (/9060|2002r|1906|990|991|993|xt-6|xt-wings|acs pro|s\/lab|kayano|nimbus|1130|1090|gt-2160|kiril|quantum|prophecy|disruptor|run star|creeper|trinomic|mostro|speedcat|cell|ray tracer|mindblower|venom|d-formation|fila 96|bb1|hovr|curry|spawn|project rock|wave|slide|salomon|gel-sonoma|affix/i.test(n)) return 'chunky';
      return 'sneakers';
  }
}

function material(cat, brand, n) {
  if (cat === 'head') return /beanie/i.test(n) ? 'knit' : 'cotton';
  if (cat === 'accessory') return /burberry/i.test(brand) ? 'wool' : 'wool';
  if (cat === 'outer') return /hoodie/i.test(n) ? 'fleece' : /velour/i.test(n) ? 'velour' : /unstoppable|ski|puffer/i.test(n) ? 'down' : /trench/i.test(n) ? 'cotton' : /varsity/i.test(n) ? 'wool' : 'nylon';
  if (cat === 'top') return /crewneck|sweatshirt/i.test(n) ? 'fleece' : /track top/i.test(n) ? 'nylon' : 'cotton';
  if (cat === 'legs') return /jeans/i.test(n) ? 'denim' : /shorts/i.test(n) ? (/terry|mesh|launch/i.test(n) ? 'mesh' : 'cotton') : /leggings/i.test(n) ? 'knit' : /joggers|sweatpants|pants/i.test(n) ? 'fleece' : 'cotton';
  if (/suede|gazelle|palermo|clyde|samba|speedcat/i.test(n)) return 'suede';
  if (/chuck|vans|old skool|authentic|slip-on|sk8|era|half cab|one star|jack purcell|knu skool|cons|checkerboard|converse/i.test(n + brand) && !/leather|pro leather|weapon/i.test(n)) return 'canvas';
  if (/jordan|air force|superstar|basket|pro leather|weapon|bb1|grant hill|fila 96|clyde|550|580|japan s|550/i.test(n + brand)) return 'leather';
  return 'mesh';
}

const RARITY_RULES = [
  ['archive', /chalayan|mcqueen|bembury|teddy santis|fragment|dior|eminem|westwood|bidjan|made in usa|big c|sky medal|addict|25th|afew|mita|travis scott|off-white jordan|x off-white|hal studios|kostadinov/i],
  ['mythic', /supreme|rick owens|fendi|haider|msgm|palm angels|comme des|cdg|fear of god|kith|concepts|patta|fieg|\bx ami\b|puma x ami|opening ceremony|our legacy|wtaps|stüssy|undercover|maison|broken arm|golf wang|tyler|gallery|metallica|fenty|freshgoods|jjjjound|jw anderson|palace|andersson|cecilie|mihara|rhude|a-cold-wall|affix|a\.p\.c|mm6|c\.p\. company gel|sour patch|coca-cola|nice kicks|super green|pepsi|staple|beams|hoolywood/i],
  ['legendary', /^jordan|stone island|burberry|c\.p\. company|y-3|s\/lab|max maskov|wave prophecy|curry 1[01]|japan reverse/i],
  ['epic', /990|991|992|993|2002r|9060|1906|550|kayano|nimbus|1130|1090|gt-2160|xt-6|xt-wings|acs pro|speedcross|xa pro|wave creation|curry|project rock|speedcat|tommy|goggle|lens hoodie|mostro|vintage 90s|reverse weave hoodie|run star|quantum 360|kiril|gel-lyte iii og|lyte v/i],
  ['rare', /new balance|asics|salomon|mizuno|under armour|air force|air max|gazelle|superstar|vans vault|vans knu|vans x|clyde|palermo|trinomic|slipstream|king indoor|easy rider|disruptor|ray tracer|venom|mindblower|thrasher|reverse weave|vintage|coach jacket|chuck 70 hi|chuck 70 low|cons|fila 96|bb1|grant hill|varsity|velour|ski jacket|white line/i],
  ['uncommon', /puma|converse|fila|vans|champion|one star|jack purcell/i],
];
const COMMON = /\btee\b|polo|beanie|joggers|shorts|sweatpants|leggings|old skool$|authentic$|slip-on$|chuck taylor all star hi|suede classic|574|327|530|original fitness|powerblend|classic logo|rochester tee|rival|launch|t7|basket classic|japan s$|vans era|vans old skool|vans authentic|vans slip-on/i;
function rarity(full, cat) {
  if (COMMON.test(full) && !/supreme|x /i.test(full)) return 'common';
  for (const [r, re] of RARITY_RULES) if (re.test(full)) return r;
  return 'uncommon';
}

const TIER = { common: [300, 0.1], uncommon: [700, 0.18], rare: [1600, 0.3], epic: [4000, 0.55], legendary: [9000, 1.0], mythic: [18000, 2.0], archive: [36000, 4.0] };
const CAT_F = { outer: 1.25, shoes: 1.15, underwear: 0.8, belt: 0.85 };

const PAL = {
  neutral: [['#e8e6df', '#15151a'], ['#1d1d22', '#f4f4f0'], ['#8a8f98', '#e8e8e8'], ['#26354f', '#c4502f'], ['#4c5236', '#d9a520'], ['#7a2e2e', '#eadfc8'], ['#b9a58a', '#5a4630']],
};
const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const KEYCOL = [
  [/bred/i, '#14141a', '#c8102e'], [/chicago/i, '#f4f2ee', '#c8102e'], [/black cement/i, '#f4f2ee', '#222226'], [/concord/i, '#f7f7f7', '#1b2a6b'],
  [/grape/i, '#f4f4f4', '#5b2d8e'], [/infrared/i, '#17171b', '#ff3b2f'], [/military black/i, '#f1f1ee', '#1f1f23'], [/space jam/i, '#0f1020', '#2145c4'],
  [/flu game/i, '#f4f2ee', '#c8102e'], [/sour patch/i, '#ffd400', '#7ed321'], [/coca-cola/i, '#d81f26', '#f6f6f6'], [/super green/i, '#1f8a4c', '#f4f4f4'],
  [/pepsi/i, '#1e4fc2', '#e5232b'], [/checkerboard/i, '#17171b', '#f5f5f5'], [/mcqueen|chalayan/i, '#17171a', '#c9c2b0'], [/black|noir/i, '#141417', '#8a8f99'],
  [/trench|burberry/i, '#c9a66b', '#7a1f1f'], [/stone island/i, '#3d4333', '#d0a31c'], [/thrasher/i, '#101012', '#ff6a1f'], [/tommy/i, '#17284f', '#d6232a'],
  [/champion/i, '#8f949d', '#d9dce2'], [/under armour/i, '#15161a', '#c8102e'], [/salomon/i, '#2b2d31', '#ff5a1f'], [/mizuno/i, '#e9ecf2', '#1c4fa3'],
  [/asics/i, '#dfe3ea', '#1f3c88'], [/new balance/i, '#a7a9ad', '#1a1a1d'], [/jordan/i, '#f2f2f0', '#c8102e'], [/vans/i, '#1b1b1f', '#f0eee8'],
  [/converse/i, '#f2efe6', '#141417'], [/puma/i, '#e8e6df', '#14141a'], [/fila/i, '#f1efe8', '#16306b'], [/adidas/i, '#f4f4f1', '#141417'], [/nike|air force|air max/i, '#f6f6f3', '#191919'],
];
function colors(full, brand, cat, i) {
  for (const [re, a, b] of KEYCOL) if (re.test(full)) return [a, b];
  const p = PAL.neutral[(hash(full) + i) % PAL.neutral.length];
  return p;
}
const pattern = (full, cat, mat) => /burberry|check|plaid/i.test(full) ? 'check' : /checkerboard/i.test(full) ? 'check' : mat === 'denim' ? 'denim' : /track (jacket|top)|velour|stripe/i.test(full) ? 'band' : /camo/i.test(full) ? 'camo' : 'solid';


// Тип из таблицы -> категория проекта. «Одежда» определяем по названию (верх/куртка/низ).
const TYPE_CAT = { 'Обувь': 'shoes', 'Низ': 'legs', 'Головной убор': 'head', 'Очки': 'face', 'Украшение': 'jewelry', 'Сумка': 'accessory', 'Аксессуар': 'accessory' };
const TYPE_MODEL = { 'Сумка': 'bag', 'Очки': 'glasses', 'Украшение': 'chain', 'Аксессуар': 'generic' };
const CAT_F2 = { ...CAT_F, jewelry: 0.9, face: 0.8, accessory: 0.7 };

const hsl2 = (h, s, l) => { const a = s * Math.min(l, 1 - l); const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return `#${f(0)}${f(8)}${f(4)}`; };

const caseRows = readRows('catalog_cases.csv');
const itemRows = readRows('catalog_items.csv');

const items = new Map();
const caseItems = new Map(); // case_id -> [slug]
for (const r of itemRows) {
  const full = r.item_name;
  const slug = slugify(full);
  const brand = r.brand;
  const name = (full.startsWith(brand + ' ') ? full.slice(brand.length + 1) : full).replace(/\s*\(женский\)$/, '');
  const fromType = TYPE_CAT[r.item_type];
  const cat = fromType ?? category(full);
  const mdl = r.item_type === 'Головной убор' ? (/beanie/i.test(full) ? 'beanie' : 'cap') : TYPE_MODEL[r.item_type] ?? model(cat, full);
  if (!items.has(slug)) {
    const mat = material(cat, brand, full);
    const [color, accent] = colors(full, brand, cat, 0);
    const rr = rarity(full, cat);
    const [v, inc] = TIER[rr];
    const f = CAT_F2[cat] ?? 1;
    items.set(slug, {
      slug, name, brand, category: cat, rarity: rr,
      baseValue: Math.round((v * f) / 10) * 10, income: Math.round(inc * f * 100) / 100,
      gender: r.gender.startsWith('Женский') ? 'female' : 'unisex', assetStatus: 'pending', imageUrl: null,
      art: { model: mdl, color, accent, pattern: pattern(full, cat, mat), material: mat },
    });
  } else if (r.gender.startsWith('Женский')) {
    items.get(slug).gender = 'female';
  }
  const list = caseItems.get(r.case_id) ?? [];
  if (!list.includes(slug)) list.push(slug);
  caseItems.set(r.case_id, list);
}

const cases = caseRows.map((c) => {
  const n = Number(c.case_id.slice(1));
  const slugs = caseItems.get(c.case_id) ?? [];
  const h = (hash(c.category) % 360);
  return {
    slug: c.case_id.toLowerCase(), name: c.case_name, theme: c.category, group: c.category,
    description: c.description, sort: n,
    design: { from: hsl2(h, 0.55, 0.72), to: hsl2((h + 40) % 360, 0.55, 0.22), ink: '#0d0f14', tag: c.category.toUpperCase() },
    items: slugs,
  };
});

// Цена кейса = ожидаемая ценность дропа × 1.3, но не ниже 30% стоимости самой дорогой вещи.
const W = { common: 55000, uncommon: 25000, rare: 12000, epic: 5500, legendary: 2000, mythic: 450, archive: 50 };
for (const c of cases) {
  const by = {};
  for (const s of c.items) { const it = items.get(s); if (it) (by[it.rarity] ??= []).push(it.baseValue); }
  const tw = Object.keys(by).reduce((a, r) => a + W[r], 0) || 1;
  const ev = Object.entries(by).reduce((a, [r, vs]) => a + (W[r] / tw) * (vs.reduce((x, y) => x + y, 0) / vs.length), 0);
  const maxV = Math.max(0, ...c.items.map((s) => items.get(s)?.baseValue ?? 0));
  c.price = Math.max(500, Math.round(Math.max(ev * 1.3, maxV * 0.3 * 1.05) / 50) * 50);
}

writeFileSync(new URL('../server/seed/catalog.data.json', import.meta.url), JSON.stringify({ cases, items: [...items.values()] }, null, 1));
const female = [...items.values()].filter((i) => i.gender === 'female').length;
console.log('cases', cases.length, 'items', items.size, 'female', female);
