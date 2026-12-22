import type { Db } from '../db/index.ts';
import { AppError, bad, conflict } from '../lib/util.ts';
import { changeBalance, grantItem, levelForXp, lockUser } from './account.ts';

/**
 * Outfit Pass: три трека. Бесплатный доступен всем, серебряный и золотой — по подписке.
 * Награды за уровни 1–10. Суммы в милли-LAVE (1000 = 1 LAVE).
 * Бесплатный: уровень n — 100·2^(n−1) LAVE и 10 опыта; на 1 уровне ещё кроссовки до 300 LAVE.
 * Серебро: LAVE ×3. Золото: LAVE ×10.
 */
export type PassTrack = 'free' | 'silver' | 'gold';
export type PassTier = 'free' | 'silver' | 'gold';
const UNIT_LAVE = 1000;
const MAX_LEVEL = 10;
const TIER_STARS: Record<PassTier, number> = { free: 0, silver: 15, gold: 150 };
const TRACK_MULT: Record<PassTrack, number> = { free: 1, silver: 3, gold: 10 };
const SHOE_MAX_VALUE = 300 * UNIT_LAVE;

export const freeLave = (level: number) => 100 * 2 ** (level - 1);

export function trackReward(track: PassTrack, level: number) {
  return { lave: freeLave(level) * TRACK_MULT[track] * UNIT_LAVE, xp: track === 'free' ? 10 : 0, shoes: track === 'free' && level === 1 };
}

const canClaim = (tier: PassTier, track: PassTrack) => track === 'free' || (track === 'silver' ? tier !== 'free' : tier === 'gold');

export async function passStatus(db: Db, userId: number) {
  const [u] = await db.query('SELECT xp, pass_tier FROM users WHERE id=$1', [userId]);
  if (!u) throw new AppError(404, 'user_not_found', 'Игрок не найден');
  const level = Math.min(MAX_LEVEL, levelForXp(Number(u.xp)));
  const tier = u.pass_tier as PassTier;
  const claims = await db.query('SELECT track, level FROM pass_claims WHERE user_id=$1', [userId]);
  const claimed = new Set(claims.map((c) => `${c.track}:${c.level}`));
  const tracks: PassTrack[] = ['free', 'silver', 'gold'];
  return {
    level, xp: Number(u.xp), maxLevel: MAX_LEVEL, tier,
    tiers: tracks.map((t) => ({ track: t, stars: TIER_STARS[t as PassTier] ?? 0, multiplier: TRACK_MULT[t], owned: canClaim(tier, t) })),
    tracks: tracks.map((track) => ({
      track, locked: !canClaim(tier, track),
      levels: Array.from({ length: MAX_LEVEL }, (_, i) => {
        const lvl = i + 1; const r = trackReward(track, lvl);
        return { level: lvl, lave: r.lave, xp: r.xp, shoes: r.shoes, gift: lvl % 3 === 0 || lvl === MAX_LEVEL,
          available: lvl <= level && canClaim(tier, track) && !claimed.has(`${track}:${lvl}`), claimed: claimed.has(`${track}:${lvl}`) };
      }),
    })),
  };
}

export async function claimPassReward(db: Db, userId: number, track: PassTrack, level: number) {
  if (!['free', 'silver', 'gold'].includes(track)) throw bad('Некорректный трек пасса');
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) throw bad('Некорректный уровень пасса');
  return db.tx(async q => {
    const { user } = await lockUser(q, userId);
    if (!user.character) throw bad('Сначала создай персонажа');
    if (!canClaim(user.pass_tier as PassTier, track)) throw conflict('Этот трек недоступен по твоей подписке', 'pass_track_locked');
    const current = Math.min(MAX_LEVEL, levelForXp(Number(user.xp)));
    if (level > current) throw conflict('Этот уровень ещё не открыт', 'pass_level_locked');
    const inserted = await q.query('INSERT INTO pass_claims(user_id,track,level) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING level', [userId, track, level]);
    if (!inserted.length) throw conflict('Награда уже получена', 'pass_reward_claimed');
    const reward = trackReward(track, level);
    if (reward.lave > 0) await changeBalance(q, user, reward.lave, 'pass_reward', { level, track });
    if (reward.xp > 0) await q.query('UPDATE users SET xp = xp + $2 WHERE id = $1', [userId, reward.xp]);
    if (reward.shoes) {
      // Кроссовки до 300 LAVE: случайная подходящая пара из каталога.
      const [shoe] = await q.query(`SELECT id FROM items WHERE category='shoes' AND base_value <= $1 ORDER BY random() LIMIT 1`, [SHOE_MAX_VALUE]);
      if (shoe) await grantItem(q, userId, Number(shoe.id), { source: 'pass', label: 'Outfit Pass' });
    }
    return { track, level, lave: reward.lave, xp: reward.xp };
  });
}

/** Для админки и тестов: выдать подписку. Оплата Stars сюда не подключена (см. payments.ts). */
export async function setPassTier(db: Db, userId: number, tier: PassTier) {
  const [r] = await db.query('UPDATE users SET pass_tier=$2 WHERE id=$1 RETURNING id', [userId, tier]);
  if (!r) throw new AppError(404, 'user_not_found', 'Игрок не найден');
  return { ok: true, tier };
}
