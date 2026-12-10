import type { Db } from '../db/index.ts';
import { AppError, bad, conflict } from '../lib/util.ts';
import { changeBalance, lockUser, levelForXp } from './account.ts';

// Награды бесплатной ветки. Значения хранятся в милли-LAVE.
export const PASS_REWARDS = [
  { level: 1, lave: 5 }, { level: 2, lave: 0 }, { level: 3, lave: 10 },
  { level: 4, lave: 0 }, { level: 5, lave: 20 }, { level: 6, lave: 0 },
  { level: 7, lave: 30 }, { level: 8, lave: 0 }, { level: 9, lave: 50 }, { level: 10, lave: 100 },
];

export async function passStatus(db: Db, userId: number) {
  const [u] = await db.query('SELECT xp FROM users WHERE id=$1', [userId]);
  if (!u) throw new AppError(404, 'user_not_found', 'Игрок не найден');
  const level = Math.min(10, levelForXp(Number(u.xp)));
  const claims = await db.query('SELECT level FROM pass_claims WHERE user_id=$1', [userId]);
  const claimed = new Set(claims.map(x => Number(x.level)));
  return {
    level, xp: Number(u.xp), maxLevel: 10,
    rewards: PASS_REWARDS.map(r => ({ ...r, available: r.level <= level && !claimed.has(r.level), claimed: claimed.has(r.level) })),
    claimedCount: claimed.size,
    tiers: { free: true, premium: false, vip: false, premiumStars: 50, vipStars: 500 },
  };
}

export async function claimPassReward(db: Db, userId: number, level: number) {
  if (!Number.isInteger(level) || level < 1 || level > PASS_REWARDS.length) throw bad('Некорректный уровень пропуска');
  return db.tx(async q => {
    const { user } = await lockUser(q, userId);
    if (!user.character) throw bad('Сначала создай персонажа');
    const current = Math.min(10, levelForXp(Number(user.xp)));
    if (level > current) throw conflict('Этот уровень ещё не открыт', 'pass_level_locked');
    const reward = PASS_REWARDS[level - 1]!;
    const inserted = await q.query('INSERT INTO pass_claims(user_id,level,reward) VALUES($1,$2,$3) ON CONFLICT(user_id,level) DO NOTHING RETURNING level', [userId, level, reward.lave * 1000]);
    if (!inserted.length) throw conflict('Награда уже получена', 'pass_reward_claimed');
    if (reward.lave > 0) await changeBalance(q, user, reward.lave * 1000, 'pass_reward', { level, track: 'free' });
    return { level, lave: reward.lave * 1000 };
  });
}
