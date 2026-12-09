import type { LeaderboardKind, LeaderRow } from '../../shared/domain.ts';
import type { Queryable } from '../db/index.ts';
import { levelForXp } from './account.ts';

const COLUMN: Record<LeaderboardKind, string> = { income: 'income_rate', value: 'collection_value', legendary: 'legendary_count', level: 'xp' };
const cache = new Map<string, { rows: { id: number; nickname: string; score: number; xp: number }[]; at: number }>();

/** Топ-50 по индексу, кэш 10 секунд; место самого игрока считается отдельным запросом. */
export async function leaderboard(q: Queryable, kind: LeaderboardKind, userId: number, ttlMs = 10_000): Promise<{ top: LeaderRow[]; me: LeaderRow | null }> {
  const col = COLUMN[kind];
  let hit = cache.get(kind);
  if (!hit || Date.now() - hit.at >= ttlMs) {
    const rows = await q.query<{ id: number; nickname: string; score: number; xp: number }>(
      `SELECT id, nickname, ${col} AS score, xp FROM users WHERE character IS NOT NULL AND NOT banned ORDER BY ${col} DESC, id LIMIT 50`);
    hit = { rows, at: Date.now() };
    cache.set(kind, hit);
  }
  const show = (score: number, xp: number) => (kind === 'level' ? levelForXp(xp) : score);
  const top = hit.rows.map((r, i) => ({ rank: i + 1, nickname: r.nickname, score: show(r.score, r.xp), level: levelForXp(r.xp), me: r.id === userId }));
  const [u] = await q.query(`SELECT nickname, ${col} AS score, xp, character IS NOT NULL AND NOT banned AS listed FROM users WHERE id = $1`, [userId]);
  if (!u?.listed) return { top, me: null };
  const [rank] = await q.query(
    `SELECT COUNT(*) + 1 AS rank FROM users WHERE character IS NOT NULL AND NOT banned AND (${col} > $1 OR (${col} = $1 AND id < $2))`, [u.score, userId]);
  return { top, me: { rank: rank!.rank, nickname: u.nickname, score: show(u.score, u.xp), level: levelForXp(u.xp), me: true } };
}
