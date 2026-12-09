import type { Db, Queryable, Row } from '../db/index.ts';
import { changeBalance, lockUser } from './account.ts';
import { getConfig } from './settings.ts';

/** Фиксирует приглашение в момент регистрации нового игрока. */
export async function createReferral(q: Queryable, referee: Row, code: string) {
  const cfg = await getConfig(q);
  const [referrer] = await q.query('SELECT id, ip_hash, banned FROM users WHERE referral_code = $1 AND character IS NOT NULL', [code]);
  if (!referrer || referrer.id === referee.id || referrer.banned) return;
  const sameNet = cfg.referral.rejectSameNetwork && referrer.ip_hash === referee.ip_hash;
  await q.query('INSERT INTO referrals (referrer_id, referee_id, status, reason) VALUES ($1,$2,$3,$4) ON CONFLICT (referee_id) DO NOTHING',
    [referrer.id, referee.id, sameNet ? 'rejected' : 'pending', sameNet ? 'same_network' : null]);
}

/**
 * Начисляет награду, когда приглашённый выполнил условия (платные кейсы + возраст аккаунта).
 * Строки игроков блокируются по возрастанию id, чтобы не было взаимных блокировок.
 */
export async function tryQualify(db: Db, refereeId: number) {
  const cfg = await getConfig(db);
  const [r] = await db.query(
    `SELECT r.id, r.referrer_id FROM referrals r JOIN users u ON u.id = r.referee_id
     WHERE r.referee_id = $1 AND r.status = 'pending' AND NOT u.banned
       AND u.paid_cases_opened >= $2 AND u.created_at <= now() - make_interval(secs => $3)`,
    [refereeId, cfg.referral.requiredPaidCases, cfg.referral.requiredAgeSec]);
  if (!r) return;
  await db.tx(async (q) => {
    const locked = new Map<number, Row>();
    for (const id of [refereeId, r.referrer_id].sort((a, b) => a - b))
      locked.set(id, (await lockUser(q, id, { allowBanned: true })).user);
    const [fresh] = await q.query("SELECT 1 FROM referrals WHERE id = $1 AND status = 'pending' FOR UPDATE", [r.id]);
    if (!fresh) return;
    const referrer = locked.get(r.referrer_id)!, referee = locked.get(refereeId)!;
    if (referrer.banned) return;
    const [today] = await q.query(
      "SELECT COUNT(*) AS n FROM referrals WHERE referrer_id = $1 AND status = 'rewarded' AND rewarded_at > now() - interval '1 day'", [referrer.id]);
    if (today!.n >= cfg.referral.dailyCapPerReferrer) return; // останется pending и начислится позже
    await q.query("UPDATE referrals SET status = 'rewarded', rewarded_at = now(), reward = $2 WHERE id = $1", [r.id, cfg.referral.referrerReward]);
    await changeBalance(q, referrer, cfg.referral.referrerReward, 'referral', { referee: referee.nickname });
    await changeBalance(q, referee, cfg.referral.refereeReward, 'referral_welcome', { referrer: referrer.nickname });
  });
}

export async function referralSummary(q: Queryable, userId: number, link: (code: string) => string) {
  const cfg = await getConfig(q);
  const [u] = await q.query('SELECT referral_code FROM users WHERE id = $1', [userId]);
  const list = await q.query(
    `SELECT u.nickname, r.status, r.reason, r.reward, r.created_at, u.paid_cases_opened FROM referrals r
     JOIN users u ON u.id = r.referee_id WHERE r.referrer_id = $1 ORDER BY r.id DESC LIMIT 100`, [userId]);
  const [t] = await q.query(
    "SELECT COUNT(*) AS invited, COUNT(*) FILTER (WHERE status = 'rewarded') AS rewarded, COALESCE(SUM(reward), 0) AS earned FROM referrals WHERE referrer_id = $1",
    [userId]);
  return {
    link: link(u!.referral_code), invited: t!.invited as number, rewarded: t!.rewarded as number, earned: Number(t!.earned),
    rules: cfg.referral,
    list: list.map((r) => ({ nickname: r.nickname, status: r.status, reason: r.reason, reward: r.reward, paidCases: r.paid_cases_opened, createdAt: r.created_at.toISOString() })),
  };
}
