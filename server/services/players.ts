import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  AGE_RANGE, FACES, HAIRSTYLES, HAIR_COLORS, HEIGHT_RANGE, SKIN_COLORS, WEIGHT_RANGE,
  type Character, type PlayerState,
} from '../../shared/domain.ts';
import type { Db, Queryable } from '../db/index.ts';
import type { TgUser } from '../lib/auth.ts';
import { bad, conflict } from '../lib/util.ts';
import { addTransaction, changeBalance, levelForXp, lockUser, xpForLevel } from './account.ts';
import { activeMultiplier } from './events.ts';
import { createReferral, tryQualify } from './referrals.ts';
import { getConfig } from './settings.ts';

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f​-‏‪-‮]/g, '').trim();
const int = (range: readonly [number, number]) => z.number().int().min(range[0]).max(range[1]);

export const characterSchema = z.object({
  name: z.string().transform(clean).pipe(z.string().min(2, 'Имя: от 2 символов').max(24, 'Имя: до 24 символов')),
  bodyType: z.enum(['masculine', 'feminine', 'neutral']),
  face: z.number().int().min(0).max(FACES.length - 1),
  hair: z.number().int().min(0).max(HAIRSTYLES.length - 1),
  hairColor: z.enum(HAIR_COLORS),
  skin: z.enum(SKIN_COLORS),
  age: int(AGE_RANGE), height: int(HEIGHT_RANGE), weight: int(WEIGHT_RANGE),
  build: z.enum(['slim', 'regular', 'athletic', 'plus']),
});

export const nicknameSchema = z.string().trim()
  .regex(/^[A-Za-zА-Яа-яЁё0-9_.]{3,18}$/, 'Никнейм: 3–18 символов, буквы, цифры, "_" и "."');

/** Находит игрока по Telegram ID или создаёт пустой аккаунт (регистрация завершается созданием персонажа). */
export async function upsertTelegramUser(db: Db, tg: TgUser, ipHash: string, startParam?: string) {
  const ref = /^ref_([a-f0-9]{10})$/.exec(startParam ?? '')?.[1] ?? null;
  const [row] = await db.query(
    `INSERT INTO users (tg_id, tg_username, tg_name, referral_code, pending_ref, ip_hash)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (tg_id) DO UPDATE SET tg_username = EXCLUDED.tg_username, tg_name = EXCLUDED.tg_name, last_seen = now()
     RETURNING id, banned, ban_reason`,
    [tg.id, tg.username ?? null, tg.first_name ?? null, randomBytes(5).toString('hex'), ref, ipHash],
  );
  return row!;
}

export async function register(db: Db, userId: number, input: { nickname: string; character: unknown }) {
  const nickname = nicknameSchema.parse(input.nickname);
  const character = characterSchema.parse(input.character);
  const cfg = await getConfig(db);
  try {
    await db.tx(async (q) => {
      const { user } = await lockUser(q, userId);
      if (user.character) throw conflict('Персонаж уже создан', 'already_registered');
      const [outfit] = await q.query("INSERT INTO outfits (user_id, name) VALUES ($1, 'Мой первый образ') RETURNING id", [userId]);
      await q.query(
        'UPDATE users SET nickname = $2, character = $3, active_outfit_id = $4, free_cases = $5, last_accrual = clock_timestamp() WHERE id = $1',
        [userId, nickname, JSON.stringify(character), outfit!.id, cfg.economy.starterFreeCases],
      );
      await changeBalance(q, user, cfg.economy.startBalance, 'start_bonus');
      if (user.pending_ref) await createReferral(q, user, user.pending_ref);
    });
  } catch (e) { throw nicknameTaken(e); }
}

function nicknameTaken(e: unknown) {
  return (e as { code?: string }).code === '23505' ? conflict('Этот никнейм уже занят', 'nickname_taken') : e;
}

export async function updateProfile(db: Db, userId: number, input: { nickname?: string; character?: unknown }) {
  const nickname = input.nickname === undefined ? null : nicknameSchema.parse(input.nickname);
  const character: Character | null = input.character === undefined ? null : characterSchema.parse(input.character);
  try {
    await db.tx(async (q) => {
      const { user } = await lockUser(q, userId);
      if (!user.character) throw bad('Сначала создай персонажа', 'not_registered');
      await q.query('UPDATE users SET nickname = COALESCE($2, nickname), character = COALESCE($3::jsonb, character) WHERE id = $1',
        [userId, nickname, character && JSON.stringify(character)]);
    });
  } catch (e) { throw nicknameTaken(e); }
}

/** Полное состояние игрока. Заодно начисляет доход и проверяет условия реферальной награды. */
export async function getState(db: Db, userId: number, opts: { logOffline?: boolean } = {}): Promise<PlayerState> {
  const earned = await db.tx(async (q) => {
    const { earned } = await lockUser(q, userId);
    if (opts.logOffline && earned > 0) await addTransaction(q, userId, 'offline_income', earned);
    await q.query('UPDATE users SET last_seen = now() WHERE id = $1', [userId]);
    return earned;
  });
  await tryQualify(db, userId);
  return readState(db, userId, opts.logOffline ? earned : 0);
}

export async function readState(q: Queryable, userId: number, offlineEarned = 0): Promise<PlayerState> {
  const cfg = await getConfig(q);
  const [u] = await q.query('SELECT *, clock_timestamp() AS now FROM users WHERE id = $1', [userId]);
  const inventory = await q.query('SELECT * FROM user_items WHERE user_id = $1 ORDER BY id DESC', [userId]);
  const outfits = await q.query(
    `SELECT o.id, o.name, o.slots,
       COALESCE(SUM(i.income), 0) AS income, COALESCE(SUM(i.base_value), 0) AS value
     FROM outfits o
     LEFT JOIN LATERAL jsonb_each_text(o.slots) s ON true
     LEFT JOIN user_items ui ON ui.id = s.value::bigint
     LEFT JOIN items i ON i.id = ui.item_id
     WHERE o.user_id = $1 GROUP BY o.id ORDER BY o.id`,
    [userId],
  );
  const multiplier = await activeMultiplier(q);
  const [rank] = await q.query(
    'SELECT COUNT(*) + 1 AS rank FROM users WHERE character IS NOT NULL AND NOT banned AND income_rate > $1', [u!.income_rate]);
  const level = levelForXp(u!.xp);
  const claimed: Date | null = u!.bonus_claimed_at;
  const availableAt = claimed ? new Date(claimed.getTime() + cfg.economy.bonusIntervalSec * 1000) : u!.now;
  return {
    serverTime: u!.now.toISOString(),
    profile: {
      id: u!.id, nickname: u!.nickname ?? '', level, xp: u!.xp, levelXp: xpForLevel(level), nextLevelXp: xpForLevel(level + 1),
      balance: u!.balance, incomeRate: u!.income_rate, effectiveRate: Math.floor(u!.income_rate * multiplier), multiplier,
      collectionValue: u!.collection_value, itemsCount: u!.items_count, legendaryCount: u!.legendary_count,
      casesOpened: u!.cases_opened, freeCases: u!.free_cases, rank: rank!.rank, offlineCapSec: cfg.economy.offlineCapSec,
    },
    character: u!.character,
    inventory: inventory.map((r) => ({
      id: r.id, itemId: r.item_id, source: r.source, sourceLabel: r.source_label, caseId: r.case_id,
      bound: r.bound, obtainedAt: r.obtained_at.toISOString(),
    })),
    outfits: outfits.map((o) => ({ id: o.id, name: o.name, slots: o.slots, income: Number(o.income), value: Number(o.value) })),
    activeOutfitId: u!.active_outfit_id,
    bonus: { amount: cfg.economy.bonusAmount, availableAt: availableAt.toISOString(), intervalSec: cfg.economy.bonusIntervalSec },
    offlineEarned,
  };
}
