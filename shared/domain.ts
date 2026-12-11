/**
 * Общие типы клиента, сервера и админки.
 * Все суммы LAVE в API и БД — целые "миллилавы" (1 LAVE = 1000), чтобы не было ошибок округления.
 */
export const UNIT = 1000;

export const CATEGORIES = [
  'head', 'face', 'outer', 'top', 'legs', 'shoes', 'jewelry', 'underwear', 'belt', 'accessory',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  head: 'Головные уборы', face: 'Лицо', outer: 'Верхняя одежда', top: 'Тело', legs: 'Ноги',
  shoes: 'Обувь', jewelry: 'Украшения', underwear: 'Бельё', belt: 'Ремни', accessory: 'Аксессуары',
};

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 'archive'] as const;
export type Rarity = (typeof RARITIES)[number];

export interface RarityStyle { label: string; color: string; defaultWeight: number }

export const ART_MODELS: Record<Category, readonly string[]> = {
  head: ['cap', 'beanie', 'bucket'],
  face: ['glasses', 'shades', 'visor', 'mask'],
  outer: ['hoodie', 'puffer', 'jacket', 'coat'],
  top: ['tee', 'longsleeve', 'sweater', 'tank'],
  legs: ['jeans', 'wide', 'cargo', 'shorts', 'skirt'],
  shoes: ['sneakers', 'boots', 'chunky'],
  jewelry: ['chain', 'pendant', 'earrings'],
  underwear: ['socks', 'highsocks', 'briefs'],
  belt: ['belt', 'studded'],
  accessory: ['bag', 'backpack', 'headphones', 'watch', 'scarf', 'generic'],
};

export const PATTERNS = ['solid', 'stripes', 'check', 'camo', 'fade', 'band', 'denim', 'metal'] as const;
export type Pattern = (typeof PATTERNS)[number];

export const MATERIALS = ['leather', 'suede', 'canvas', 'mesh', 'knit', 'cotton', 'fleece', 'denim', 'nylon', 'down', 'wool', 'velour', 'metal'] as const;
export type Material = (typeof MATERIALS)[number];
export interface ItemArt { model: string; color: string; accent: string; pattern: Pattern; material?: Material }

export interface ItemDef {
  id: number; slug: string; name: string; brand: string; category: Category; rarity: Rarity;
  baseValue: number; income: number; art: ItemArt; imageUrl: string | null;
  /** Для кого вещь: женская или унисекс (по таблице). */ gender: 'female' | 'unisex';
  /** Статус ассета: pending — нет фото, ready — фото подключено. */ assetStatus: 'pending' | 'ready';
}

export interface OwnedItem {
  id: number; itemId: number; source: string; sourceLabel: string; caseId: number | null;
  bound: boolean; obtainedAt: string;
}

export const BODY_TYPES = { masculine: 'Мужской', feminine: 'Женский', neutral: 'Нейтральный' } as const;
export const BUILDS = { slim: 'Худощавое', regular: 'Среднее', athletic: 'Атлетичное', plus: 'Плотное' } as const;
export const FACES = ['Мягкое', 'Острое', 'Круглое', 'Строгое'] as const;
export const HAIRSTYLES = ['Под ноль', 'Кроп', 'Пробор', 'Кудри', 'Длинные', 'Пучок', 'Хвост', 'Ирокез'] as const;
export const HAIR_COLORS = ['#15110f', '#3b2519', '#6b4226', '#a8713a', '#d9b374', '#e9e4da', '#a3382b', '#c25b8e', '#4b6ea8'] as const;
export const SKIN_COLORS = ['#f6d7c3', '#ecc0a0', '#d9a37c', '#bd835b', '#96603f', '#6f432c', '#4a2c1e'] as const;
export const AGE_RANGE = [18, 80] as const;
export const HEIGHT_RANGE = [150, 210] as const;
export const WEIGHT_RANGE = [45, 130] as const;

export interface Character {
  name: string;
  bodyType: keyof typeof BODY_TYPES;
  face: number; hair: number; hairColor: string; skin: string;
  age: number; height: number; weight: number;
  build: keyof typeof BUILDS;
}

export const DEFAULT_CHARACTER: Character = {
  name: '', bodyType: 'neutral', face: 0, hair: 2, hairColor: HAIR_COLORS[1], skin: SKIN_COLORS[1],
  age: 22, height: 176, weight: 68, build: 'regular',
};

export type Slots = Partial<Record<Category, number>>;
export interface Outfit { id: number; name: string; slots: Slots; income: number; value: number }

export interface PlayerState {
  serverTime: string;
  profile: {
    id: number; nickname: string; level: number; xp: number; levelXp: number; nextLevelXp: number;
    balance: number; incomeRate: number; effectiveRate: number; multiplier: number;
    collectionValue: number; itemsCount: number; legendaryCount: number; casesOpened: number;
    freeCases: number; rank: number; offlineCapSec: number;
  };
  character: Character | null;
  inventory: OwnedItem[];
  outfits: Outfit[];
  activeOutfitId: number | null;
  bonus: { amount: number; availableAt: string; intervalSec: number };
  offlineEarned: number;
}

export interface Catalog {
  rarities: Record<Rarity, RarityStyle>;
  items: ItemDef[];
  cases: CaseDef[];
  upgrade: { houseEdge: number; minChance: number; maxChance: number; failureRefundPct: number };
  sellRate: number;
  maxOutfits: number;
  freeCaseSlug: string;
}

export interface CaseDef {
  id: number; slug: string; name: string; theme: string; description: string; price: number;
  design: { from: string; to: string; ink: string; tag: string };
  drops: { itemId: number; chance: number }[];
  rarityChances: Partial<Record<Rarity, number>>;
}

export interface OpenResult { userItemId: number; itemId: number; free: boolean; isNew: boolean }
export interface UpgradeQuote { chance: number; stake: number; inputValue: number; targetValue: number }
export interface UpgradeResult { success: boolean; chance: number; roll: number; newUserItemId: number | null; refund: number }

export type LeaderboardKind = 'income' | 'value' | 'legendary' | 'level';
export interface LeaderRow { rank: number; nickname: string; score: number; level: number; me: boolean }
