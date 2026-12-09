import { z } from 'zod';
import { RARITIES, UNIT, type Rarity, type RarityStyle } from '../../shared/domain.ts';
import type { Queryable } from '../db/index.ts';

const money = z.number().int().min(0).max(1e13);
const rarityStyle = z.object({ label: z.string().min(1), color: z.string().regex(/^#[0-9a-f]{6}$/i), defaultWeight: z.number().int().min(0) });

export const configSchema = z.object({
  economy: z.object({
    startBalance: money,
    starterFreeCases: z.number().int().min(0).max(10),
    freeCaseSlug: z.string(),
    bonusAmount: money,
    bonusIntervalSec: z.number().int().min(60),
    offlineCapSec: z.number().int().min(60).max(30 * 86400),
    sellRate: z.number().min(0).max(0.9),
    maxOutfits: z.number().int().min(1).max(50),
  }),
  upgrade: z.object({
    houseEdge: z.number().min(0).max(0.9),
    minChance: z.number().min(0.0001).max(1),
    maxChance: z.number().min(0.0001).max(1),
    failureRefundPct: z.number().min(0).max(0.9),
  }).refine((u) => u.minChance <= u.maxChance, 'minChance не может быть больше maxChance'),
  referral: z.object({
    referrerReward: money, refereeReward: money,
    requiredPaidCases: z.number().int().min(0),
    requiredAgeSec: z.number().int().min(0),
    dailyCapPerReferrer: z.number().int().min(0),
    rejectSameNetwork: z.boolean(),
  }),
  rarities: z.object(Object.fromEntries(RARITIES.map((r) => [r, rarityStyle])) as Record<Rarity, typeof rarityStyle>),
});
export type GameConfig = z.infer<typeof configSchema>;

const style = (label: string, color: string, defaultWeight: number): RarityStyle => ({ label, color, defaultWeight });

export const DEFAULT_CONFIG: GameConfig = {
  economy: {
    startBalance: 100 * UNIT, starterFreeCases: 1, freeCaseSlug: '2k22',
    bonusAmount: 100 * UNIT, bonusIntervalSec: 3 * 3600, offlineCapSec: 12 * 3600,
    sellRate: 0.3, maxOutfits: 12,
  },
  upgrade: { houseEdge: 0.08, minChance: 0.01, maxChance: 0.75, failureRefundPct: 0 },
  referral: {
    referrerReward: 1000 * UNIT, refereeReward: 500 * UNIT, requiredPaidCases: 3,
    requiredAgeSec: 24 * 3600, dailyCapPerReferrer: 10, rejectSameNetwork: true,
  },
  rarities: {
    common: style('Common', '#9a9ca3', 55000),
    uncommon: style('Uncommon', '#5fd38d', 25000),
    rare: style('Rare', '#4aa8ff', 12000),
    epic: style('Epic', '#b57bff', 5500),
    legendary: style('Legendary', '#ffb23e', 2000),
    mythic: style('Mythic', '#ff4d6d', 450),
    archive: style('Archive', '#d8ff3e', 50),
  },
};

let cache: { value: GameConfig; at: number } | null = null;

/** Кэш на 5 секунд: изменения из админки быстро доходят до всех инстансов. */
export async function getConfig(q: Queryable): Promise<GameConfig> {
  if (cache && Date.now() - cache.at < 5000) return cache.value;
  const [row] = await q.query("SELECT value FROM settings WHERE key = 'game'");
  const value = row ? configSchema.parse(row.value) : DEFAULT_CONFIG;
  cache = { value, at: Date.now() };
  return value;
}

export async function saveConfig(q: Queryable, input: unknown): Promise<GameConfig> {
  const value = configSchema.parse(input);
  await q.query("INSERT INTO settings (key, value) VALUES ('game', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(value)]);
  cache = null;
  return value;
}

export const resetConfigCache = () => { cache = null; };
