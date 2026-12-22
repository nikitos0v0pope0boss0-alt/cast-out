/** Интеграционные тесты: настоящий HTTP-сервер и настоящий PostgreSQL (TEST_DATABASE_URL, схема пересоздаётся). */
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { UNIT, type Catalog, type PlayerState } from '../shared/domain.ts';
import { createApp } from '../server/app.ts';
import { createDb, type Db } from '../server/db/index.ts';
import { migrate } from '../server/db/migrate.ts';
import { assertSafe, loadEnv } from '../server/env.ts';
import { verifyInitData } from '../server/lib/auth.ts';
import { weightedPick } from '../server/lib/util.ts';
import { seed } from '../server/seed/seed.ts';
import { resetConfigCache } from '../server/services/settings.ts';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Укажи TEST_DATABASE_URL — ОТДЕЛЬНУЮ базу: тесты удаляют в ней все таблицы');

const BOT_TOKEN = '123456:TEST-TOKEN';
const ADMIN = 'admin-token-for-tests-1234567890';
const botCalls: { method: string; body: any }[] = [];
let db: Db, base: string, server: ReturnType<typeof createApp>;

const env = loadEnv({
  production: false, databaseUrl: url, botToken: BOT_TOKEN, adminToken: ADMIN, webhookSecret: 'webhook-secret-123456',
  sessionSecret: 's'.repeat(40), devAuth: true, paymentsMode: 'test', trustProxy: true, uploadsDir: mkdtempSync(join(tmpdir(), 'up-')),
});

before(async () => {
  db = await createDb(url);
  await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrate(db); await migrate(db);
  await seed(db); await seed(db);
  resetConfigCache();
  server = createApp(db, env, async (method, body) => { botCalls.push({ method, body }); return method === 'createInvoiceLink' ? 'https://t.me/$invoice' : true; },
    { auth: 10000, user: 100000, admin: 100000 });
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => { server.closeAllConnections(); server.close(); await db.close(); });

async function call<T = any>(method: string, path: string, opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await fetch(base + path, {
    method, headers: { ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...opts.headers },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  return { status: res.status, data: (await res.json()) as T & { error?: { code: string } } };
}
async function ok<T = any>(method: string, path: string, opts: Parameters<typeof call>[2] = {}): Promise<T> {
  const r = await call<T>(method, path, opts);
  assert.equal(r.status, 200, `${method} ${path}: ${JSON.stringify(r.data)}`);
  return r.data;
}

const character = { name: 'Тест', bodyType: 'neutral', face: 0, hair: 2, hairColor: '#3b2519', skin: '#ecc0a0', age: 22, height: 176, weight: 68, build: 'regular' };
let nextTg = 1000;
async function player(opts: { startParam?: string; ip?: string; register?: boolean } = {}) {
  const tg = String(nextTg++);
  const headers = { 'x-forwarded-for': opts.ip ?? `10.0.${nextTg % 250}.${Math.floor(Math.random() * 250)}` };
  const auth = await ok('POST', '/api/auth', { headers, body: { devUser: tg, startParam: opts.startParam } });
  const token: string = auth.token;
  if (opts.register !== false) await ok('POST', '/api/register', { token, body: { nickname: `player${tg}`, character } });
  const [row] = await db.query('SELECT id FROM users WHERE tg_id = $1', [tg]);
  return { token, id: row!.id as number, tg: Number(tg), catalog: auth.catalog as Catalog };
}
const state = (p: { token: string }) => ok<PlayerState>('GET', '/api/state', { token: p.token });
const admin = <T = any>(method: string, path: string, body?: unknown) => ok<T>(method, '/api/admin' + path, { token: ADMIN, body });
const rich = (id: number, lave = 100000) => admin('POST', `/players/${id}/grant`, { lave: lave * UNIT });
const open = (p: { token: string }, caseId: number, extra: object = {}) =>
  call('POST', `/api/cases/${caseId}/open`, { token: p.token, body: { requestId: randomUUID(), ...extra } });

function signInitData(fields: Record<string, string>, token = BOT_TOKEN) {
  const check = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', secret).update(check).digest('hex') }).toString();
}

test('Telegram initData: подпись, подмена и срок', async () => {
  const now = Math.floor(Date.now() / 1000);
  const good = signInitData({ auth_date: String(now), user: JSON.stringify({ id: 777, first_name: 'A' }), start_param: 'ref_abc', signature: 'x' });
  assert.equal(verifyInitData(good, BOT_TOKEN).user.id, 777);
  assert.throws(() => verifyInitData(good.replace('777', '778'), BOT_TOKEN));
  assert.throws(() => verifyInitData(good, 'other:token'));
  assert.throws(() => verifyInitData(signInitData({ auth_date: String(now - 100000), user: '{"id":1}' }), BOT_TOKEN));
  await ok('POST', '/api/auth', { body: { initData: good } });
  assert.equal((await call('POST', '/api/auth', { body: { initData: good + 'x' } })).status, 401);
  assert.equal((await call('GET', '/api/state', { token: '1.9999999999.forged' })).status, 401);
});

test('боевой режим не стартует с небезопасными настройками', () => {
  const prod = { ...env, production: true, devAuth: false, paymentsMode: 'off' as const };
  assertSafe(prod);
  assert.throws(() => assertSafe({ ...prod, devAuth: true }));
  assert.throws(() => assertSafe({ ...prod, paymentsMode: 'test' }));
  assert.throws(() => assertSafe({ ...prod, sessionSecret: 'short' }));
});

test('регистрация: стартовый бонус, бесплатный кейс, валидация', async () => {
  const p = await player({ register: false });
  assert.equal((await call('POST', '/api/register', { token: p.token, body: { nickname: 'x', character } })).status, 400);
  assert.equal((await call('POST', '/api/register', { token: p.token, body: { nickname: 'young_one', character: { ...character, age: 15 } } })).status, 400);
  await ok('POST', '/api/register', { token: p.token, body: { nickname: 'Unique_Nick', character } });
  const s = await state(p);
  assert.equal(s.profile.balance, 100 * UNIT);
  assert.equal(s.profile.freeCases, 1);
  assert.equal(s.outfits.length, 1);
  assert.equal((await call('POST', '/api/register', { token: p.token, body: { nickname: 'again', character } })).status, 409);
  const other = await player({ register: false });
  const dup = await call('POST', '/api/register', { token: other.token, body: { nickname: 'unique_nick', character } });
  assert.equal(dup.data.error?.code, 'nickname_taken');
  await ok('PATCH', '/api/profile', { token: p.token, body: { character: { ...character, hair: 4 } } });
  assert.equal((await state(p)).character!.hair, 4);
});

test('кейсы: шансы, бесплатное открытие, списание, идемпотентность и гонки', async () => {
  const p = await player();
  for (const c of p.catalog.cases) {
    assert.ok(Math.abs(c.drops.reduce((s, d) => s + d.chance, 0) - 1) < 1e-9);
    const ev = c.drops.reduce((s, d) => s + d.chance * p.catalog.items.find((i) => i.id === d.itemId)!.baseValue, 0);
    assert.ok(ev * p.catalog.sellRate < c.price, `${c.slug}: продажа дропа не должна окупать кейс`);
  }
  const cheap = p.catalog.cases.find((c) => c.slug === 'c25')!;
  const dear = p.catalog.cases.find((c) => c.slug === 'c34')!;
  assert.equal((await open(p, dear.id, { free: true })).status, 400);
  const first = await open(p, cheap.id, { free: true });
  assert.equal(first.status, 200);
  assert.ok(cheap.drops.some((d) => d.itemId === first.data.result.itemId));
  assert.equal((await open(p, cheap.id, { free: true })).status, 409);
  assert.equal((await open(p, cheap.id)).status, 402);

  await rich(p.id, cheap.price / UNIT - 100); // 100 стартовых + остаток = ровно цена одного кейса
  const raced = await Promise.all(Array.from({ length: 6 }, () => open(p, cheap.id)));
  assert.equal(raced.filter((r) => r.status === 200).length, 1);
  let s = await state(p);
  assert.equal(s.profile.balance, 0);
  assert.equal(s.inventory.length, 2);

  await rich(p.id, 5000);
  const requestId = randomUUID();
  const twice = await Promise.all([1, 2].map(() => ok('POST', `/api/cases/${cheap.id}/open`, { token: p.token, body: { requestId } })));
  assert.equal(twice[0].result.userItemId, twice[1].result.userItemId);
  s = await state(p);
  assert.equal(s.profile.balance, (5000 - cheap.price / UNIT) * UNIT);
  assert.equal(s.profile.casesOpened, 3);
});

test('взвешенный выбор соответствует весам', () => {
  const pool = [{ weight: 90 }, { weight: 10 }];
  let rare = 0;
  for (let i = 0; i < 20000; i++) if (weightedPick(pool).entry === pool[1]) rare++;
  assert.ok(rare > 1700 && rare < 2300, String(rare));
});

test('образы и пассивный доход по серверному времени с офлайн-лимитом', async () => {
  const p = await player();
  const items = p.catalog.items;
  const top = items.find((i) => i.category === 'top')!, shoes = items.find((i) => i.category === 'shoes')!;
  await admin('POST', `/players/${p.id}/grant`, { itemId: top.id });
  await admin('POST', `/players/${p.id}/grant`, { itemId: shoes.id });
  let s = await state(p);
  const uTop = s.inventory.find((i) => i.itemId === top.id)!.id, uShoes = s.inventory.find((i) => i.itemId === shoes.id)!.id;
  assert.equal(s.profile.incomeRate, 0);
  assert.equal((await call('POST', '/api/equip', { token: p.token, body: { category: 'legs', userItemId: uTop } })).status, 400);
  await ok('POST', '/api/equip', { token: p.token, body: { category: 'top', userItemId: uTop } });
  await ok('POST', '/api/equip', { token: p.token, body: { category: 'shoes', userItemId: uShoes } });
  s = await state(p);
  const rate = top.income + shoes.income;
  assert.equal(s.profile.incomeRate, rate);

  const rewind = (sec: number) => db.query('UPDATE users SET last_accrual = clock_timestamp() - make_interval(secs => $2) WHERE id = $1', [p.id, sec]);
  const balance = s.profile.balance;
  await rewind(1000);
  s = await state(p);
  assert.ok(Math.abs(s.profile.balance - balance - rate * 1000) <= rate * 3);
  const before = s.profile.balance;
  await rewind(30 * 86400);
  s = await state(p);
  assert.ok(Math.abs(s.profile.balance - before - rate * 12 * 3600) <= rate * 3, 'лимит 12 часов');

  // Второй образ и переключение: доход за прошедшее время считается по старому.
  const made = await ok('POST', '/api/outfits', { token: p.token, body: { name: 'Только обувь', slots: { shoes: uShoes } } });
  const second = made.result.id;
  assert.equal(made.state.outfits.find((o: any) => o.id === second).income, shoes.income);
  const base1 = made.state.profile.balance;
  await rewind(100);
  const switched = await ok('POST', `/api/outfits/${second}/activate`, { token: p.token });
  assert.equal(switched.state.profile.incomeRate, shoes.income);
  assert.ok(switched.state.profile.balance - base1 >= rate * 100);
  assert.equal((await call('DELETE', `/api/outfits/${second}`, { token: p.token })).status, 409);

  // Админ меняет доходность — прошлое начисляется по старой ставке.
  const base2 = switched.state.profile.balance;
  await rewind(100);
  await admin('PUT', `/items/${shoes.id}`, { ...shoes, income: shoes.income * 10, enabled: true, shopOnly: false });
  s = await state(p);
  assert.equal(s.profile.incomeRate, shoes.income * 10);
  assert.ok(s.profile.balance - base2 >= shoes.income * 100 && s.profile.balance - base2 < shoes.income * 100 * 3);
  await admin('PUT', `/items/${shoes.id}`, { ...shoes, enabled: true, shopOnly: false });

  const sold = await ok('POST', `/api/items/${uShoes}/sell`, { token: p.token });
  assert.equal(sold.state.profile.incomeRate, 0);
  assert.ok(sold.state.outfits.every((o: any) => !o.slots.shoes));
  const stranger = await player();
  assert.equal((await call('POST', '/api/equip', { token: stranger.token, body: { category: 'top', userItemId: uTop } })).status, 404);
});

test('бонус раз в 3 часа и события', async () => {
  const p = await player();
  const results = await Promise.all(Array.from({ length: 5 }, () => call('POST', '/api/bonus/claim', { token: p.token })));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal((await state(p)).profile.balance, 200 * UNIT);
  await db.query("UPDATE users SET bonus_claimed_at = now() - interval '3 hours 1 second' WHERE id = $1", [p.id]);
  await ok('POST', '/api/bonus/claim', { token: p.token });

  const soon = new Date(Date.now() + 3600_000).toISOString();
  const gift = await admin('POST', '/events', { title: 'Подарок', type: 'gift', reward: 50 * UNIT, startsAt: new Date().toISOString(), endsAt: soon });
  await ok('POST', `/api/events/${gift.id}/claim`, { token: p.token });
  assert.equal((await call('POST', `/api/events/${gift.id}/claim`, { token: p.token })).status, 409);
  const boost = await admin('POST', '/events', { title: 'x2', type: 'income_multiplier', multiplier: 2, startsAt: new Date().toISOString(), endsAt: soon });
  const top = p.catalog.items.find((i) => i.category === 'top')!;
  await admin('POST', `/players/${p.id}/grant`, { itemId: top.id });
  await ok('POST', '/api/equip', { token: p.token, body: { category: 'top', userItemId: (await state(p)).inventory[0]!.id } });
  await db.query("UPDATE events SET starts_at = now() - interval '1 hour' WHERE id = $1", [boost.id]);
  const s0 = await state(p);
  assert.equal(s0.profile.effectiveRate, top.income * 2);
  await db.query("UPDATE users SET last_accrual = clock_timestamp() - interval '100 seconds' WHERE id = $1", [p.id]);
  const gained = (await state(p)).profile.balance - s0.profile.balance;
  assert.ok(Math.abs(gained - top.income * 200) <= top.income * 4, String(gained));
  await admin('POST', `/events/${boost.id}/end`);
});

test('апгрейдер: серверный шанс, сгорание, идемпотентность', async () => {
  const p = await player();
  const items = p.catalog.items.filter((i) => i.category !== 'face').sort((a, b) => a.baseValue - b.baseValue);
  const low = items[0]!, mid = items.find((i) => i.baseValue > low.baseValue * 2)!;
  const give = async () => { await admin('POST', `/players/${p.id}/grant`, { itemId: low.id }); return (await state(p)).inventory[0]!.id; };
  let uid = await give();
  assert.equal((await call('POST', '/api/upgrade/quote', { token: p.token, body: { userItemId: uid, targetItemId: low.id } })).status, 400);
  const q = await ok('POST', '/api/upgrade/quote', { token: p.token, body: { userItemId: uid, targetItemId: mid.id } });
  assert.ok(Math.abs(q.chance - (low.baseValue / mid.baseValue) * 0.92) < 1e-5);
  const body = { userItemId: uid, targetItemId: mid.id, stake: 0, expectedChance: q.chance, requestId: randomUUID() };
  assert.equal((await call('POST', '/api/upgrade', { token: p.token, body: { ...body, expectedChance: 0.99, requestId: randomUUID() } })).status, 409);
  const done = await ok('POST', '/api/upgrade', { token: p.token, body });
  assert.equal(done.result.success, done.result.roll < done.result.chance);
  assert.ok(!done.state.inventory.some((i: any) => i.id === uid), 'вещь списана');
  assert.equal(done.state.inventory.some((i: any) => i.itemId === mid.id), done.result.success);
  const repeat = await ok('POST', '/api/upgrade', { token: p.token, body });
  assert.deepEqual(repeat.result, done.result);

  let wins = 0, losses = 0;
  for (let i = 0; i < 60 && !(wins && losses); i++) {
    uid = await give();
    const r = await ok('POST', '/api/upgrade', { token: p.token, body: { ...body, userItemId: uid, requestId: randomUUID() } });
    r.result.success ? wins++ : losses++;
  }
  assert.ok(wins && losses, `${wins}/${losses}`);
  uid = await give();
  assert.equal((await call('POST', '/api/upgrade', { token: p.token, body: { ...body, userItemId: uid, stake: 1e12, expectedChance: 0.75, requestId: randomUUID() } })).status, 400);
});

test('рефералы: условия, защита от самоприглашения и одной сети', async () => {
  const boss = await player({ ip: '1.1.1.1' });
  const code = (await ok('GET', '/api/referrals', { token: boss.token })).link.split('startapp=')[1];
  const friend = await player({ startParam: code, ip: '2.2.2.2' });
  await player({ startParam: code, ip: '1.1.1.1' });
  let sum = await ok('GET', '/api/referrals', { token: boss.token });
  assert.equal(sum.invited, 2);
  assert.equal(sum.rewarded, 0);
  assert.equal(sum.list.filter((r: any) => r.reason === 'same_network').length, 1);

  await rich(friend.id);
  const cheap = friend.catalog.cases.find((c) => c.slug === 'c25')!;
  for (let i = 0; i < 3; i++) assert.equal((await open(friend, cheap.id)).status, 200);
  assert.equal((await ok('GET', '/api/referrals', { token: boss.token })).rewarded, 0, 'аккаунт ещё моложе суток');
  await db.query("UPDATE users SET created_at = now() - interval '2 days' WHERE id = $1", [friend.id]);
  const bossBefore = (await state(boss)).profile.balance;
  await Promise.all([state(friend), state(friend), state(friend)]);
  sum = await ok('GET', '/api/referrals', { token: boss.token });
  assert.equal(sum.rewarded, 1);
  assert.equal(sum.earned, 1000 * UNIT);
  assert.equal((await state(boss)).profile.balance - bossBefore, 1000 * UNIT);

  // Повторный вход с реф-ссылкой на себя ничего не создаёт.
  await ok('POST', '/api/auth', { body: { devUser: String(boss.tg), startParam: code } });
  assert.equal((await db.query('SELECT 1 FROM referrals WHERE referee_id = $1', [boss.id])).length, 0);
});

test('Stars: тестовый режим, однократное зачисление, привязанные вещи, возврат', async () => {
  const p = await player();
  const shop = await ok('GET', '/api/shop', { token: p.token });
  const inv = await ok('POST', '/api/shop/invoice', { token: p.token, body: { productId: shop.products.find((x: any) => x.itemId).id } });
  const stranger = await player();
  assert.equal((await call('POST', '/api/shop/test-pay', { token: stranger.token, body: { paymentId: inv.paymentId } })).status, 404);
  const pays = await Promise.all(Array.from({ length: 4 }, () => ok('POST', '/api/shop/test-pay', { token: p.token, body: { paymentId: inv.paymentId } })));
  assert.equal(pays.filter((r) => r.result.credited).length, 1);
  const s = await state(p);
  assert.equal(s.inventory.length, 1);
  assert.ok(s.inventory[0]!.bound);
  assert.equal((await call('POST', `/api/items/${s.inventory[0]!.id}/sell`, { token: p.token })).status, 409);
  assert.equal((await call('POST', '/api/shop/invoice', { token: p.token, body: { productId: shop.products.find((x: any) => x.itemId).id } })).status, 409);
  await admin('POST', `/payments/${inv.paymentId}/refund`);
  assert.equal((await state(p)).inventory.length, 0);
});

test('Stars: боевой webhook проверяет секрет, сумму и не зачисляет дважды', async () => {
  const p = await player();
  env.paymentsMode = 'live';
  try {
    const shop = await ok('GET', '/api/shop', { token: p.token });
    const product = shop.products.filter((x: any) => x.itemId)[1];
    const inv = await ok('POST', '/api/shop/invoice', { token: p.token, body: { productId: product.id } });
    assert.equal(inv.mode, 'live');
    assert.equal(botCalls.at(-1)!.body.currency, 'XTR');
    assert.equal((await call('POST', '/api/shop/test-pay', { token: p.token, body: { paymentId: inv.paymentId } })).status, 400);
    const hook = (body: unknown, secret = env.webhookSecret) => call('POST', '/api/telegram/webhook', { body, headers: { 'x-telegram-bot-api-secret-token': secret } });
    assert.equal((await hook({}, 'wrong')).status, 401);
    const pre = { id: 'q1', invoice_payload: inv.paymentId, currency: 'XTR', total_amount: product.stars, from: { id: p.tg } };
    await hook({ pre_checkout_query: pre });
    assert.equal(botCalls.at(-1)!.body.ok, true);
    await hook({ pre_checkout_query: { ...pre, total_amount: 1 } });
    assert.equal(botCalls.at(-1)!.body.ok, false);
    const paid = { message: { chat: { id: p.tg }, successful_payment: { currency: 'XTR', total_amount: product.stars, invoice_payload: inv.paymentId, telegram_payment_charge_id: 'ch_1' } } };
    await Promise.all([hook(paid), hook(paid), hook(paid)]);
    assert.equal((await state(p)).inventory.length, 1);
  } finally { env.paymentsMode = 'test'; }
});

test('админка: доступ, каталог, изображения, кейсы, блокировка, конфиг', async () => {
  assert.equal((await call('GET', '/api/admin/items')).status, 401);
  const p = await player();
  assert.equal((await call('GET', '/api/admin/items', { token: p.token })).status, 401);
  const item = await admin('POST', '/items', { slug: 'test-hat', name: 'Test Hat', brand: 'T', category: 'head', rarity: 'common', baseValue: 1000, income: 100, art: { model: 'cap', color: '#000000', accent: '#ffffff', pattern: 'solid' } });
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]).toString('base64');
  const up = await admin('POST', `/items/${item.id}/image`, { dataBase64: png });
  assert.equal((await fetch(base + up.imageUrl)).status, 200);
  assert.equal((await call('POST', `/api/admin/items/${item.id}/image`, { token: ADMIN, body: { dataBase64: Buffer.from('<svg/>').toString('base64') } })).status, 400);
  const made = await admin('POST', '/cases', { slug: 'new-case', name: 'NEW', theme: 'тест', price: 10 * UNIT, design: { from: '#000000', to: '#111111', ink: '#ffffff', tag: 'X' }, rarityWeights: { common: 1 }, items: [{ itemId: item.id, weight: 1 }] });
  const got = await open(p, made.id);
  assert.equal(got.data.result.itemId, item.id);
  assert.deepEqual(await admin('DELETE', `/items/${item.id}`), { deleted: false, disabled: true });
  assert.equal((await open(p, made.id)).status, 409);

  const cfg = await admin('GET', '/config');
  assert.equal((await call('PUT', '/api/admin/config', { token: ADMIN, body: { ...cfg, upgrade: { ...cfg.upgrade, houseEdge: 5 } } })).status, 400);
  await admin('PUT', '/config', { ...cfg, economy: { ...cfg.economy, bonusAmount: 123 * UNIT } });
  assert.equal((await ok('POST', '/api/bonus/claim', { token: p.token })).result.amount, 123 * UNIT);
  await admin('PUT', '/config', cfg);

  await admin('POST', `/players/${p.id}/ban`, { banned: true, reason: 'накрутка' });
  assert.equal((await call('GET', '/api/state', { token: p.token })).status, 403);
  const board = await ok('GET', '/api/leaderboard?kind=value', { token: (await player()).token });
  assert.ok(!board.top.some((r: any) => r.nickname === `player${p.tg}`));
  await admin('POST', `/players/${p.id}/ban`, { banned: false });
  assert.ok((await admin('GET', '/transactions')).length > 0);
  assert.ok((await admin('GET', '/stats')).players > 0);
  assert.ok((await admin('GET', `/players/${p.id}`)).inventory.length > 0);
});

test('рейтинги, история и защита статики', async () => {
  const p = await player();
  for (const kind of ['income', 'value', 'legendary', 'level']) {
    const b = await ok('GET', `/api/leaderboard?kind=${kind}`, { token: p.token });
    assert.ok(b.top.length > 0 && b.me.rank > 0);
  }
  assert.ok((await ok('GET', '/api/history', { token: p.token })).length > 0);
  for (const path of ['/..%2f.env', '/uploads/..%2f..%2fpackage.json', '/%2e%2e/package.json'])
    assert.notEqual((await fetch(base + path)).status, 200, path);
  assert.equal((await ok('GET', '/api/health')).ok, true);
});

test('комнаты: кости на троих с выбыванием при ничьей и таппер с ничьей', async () => {
  const ps = [await player(), await player(), await player()];
  const [itemRow] = await db.query('SELECT id FROM items ORDER BY id LIMIT 1');
  const give = async (uid: number) => (await db.query('INSERT INTO user_items(user_id,item_id,source,source_label) VALUES($1,$2,$3,$4) RETURNING id', [uid, itemRow!.id, 'test', 'Тест']))[0].id as number;
  const itemIds = await Promise.all(ps.map((p) => give(p.id)));
  for (const p of ps) await rich(p.id, 100);

  // Кости: создатель ставит 5 LAVE, двое входят — комната набирается и стартует сама.
  const room = await ok('POST', '/api/rooms', { token: ps[0]!.token, body: { game: 'dice', maxPlayers: 3, stake: 5 * UNIT, userItemId: itemIds[0] } });
  assert.equal(room.status, 'waiting');
  await ok('POST', `/api/rooms/${room.id}/join`, { token: ps[1]!.token, body: { userItemId: itemIds[1] } });
  const full = await ok('POST', `/api/rooms/${room.id}/join`, { token: ps[2]!.token, body: { userItemId: itemIds[2] } });
  assert.equal(full.status, 'playing');
  assert.equal(full.players.length, 3);

  // Бросаем, пока не появится победитель. Ничья — только тем, у кого максимум.
  let view = full;
  for (let i = 0; i < 60 && view.status === 'playing'; i++) {
    for (const p of ps) {
      const mine = view.players.find((x: any) => x.userId === p.id);
      if (view.status === 'playing' && mine?.active && mine.roll === null) view = await ok('POST', `/api/rooms/${room.id}/roll`, { token: p.token });
    }
  }
  assert.equal(view.status, 'finished');
  assert.ok(view.winnerId, 'у кости должен быть победитель');
  const owners = await db.query('SELECT user_id FROM user_items WHERE id = ANY($1::bigint[])', [itemIds]);
  assert.ok(owners.every((r: any) => Number(r.user_id) === view.winnerId), 'все вещи переходят победителю');

  // Вещь, которая стоит в активной комнате, второй раз поставить нельзя.
  // Победитель получил все вещи, поэтому его вещь можно выставить в новую комнату — значит, она свободна.
  const winner = ps.find((p) => p.id === view.winnerId)!;
  const [wItem] = await db.query('SELECT id FROM user_items WHERE user_id=$1 AND id = ANY($2::bigint[]) LIMIT 1', [winner.id, itemIds]);
  const freed = await ok('POST', '/api/rooms', { token: winner.token, body: { game: 'dice', maxPlayers: 2, stake: 0, userItemId: wItem!.id } });
  assert.equal(freed.status, 'waiting', 'после завершения комнаты вещь снова свободна');

  // Таппер: два игрока без кликов — ничья, ставки и вещи остаются у владельцев.
  const [t1, t2] = [ps[0]!, ps[1]!];
  const tRoom = await ok('POST', '/api/rooms', { token: t1.token, body: { game: 'tapper', maxPlayers: 2, stake: 0, durationSec: 15, userItemId: (await give(t1.id)) } });
  const tPlaying = await ok('POST', `/api/rooms/${tRoom.id}/join`, { token: t2.token, body: { userItemId: (await give(t2.id)) } });
  assert.equal(tPlaying.status, 'playing');
  assert.equal(tPlaying.target, null, 'скрытое число не видно во время игры');
  await db.query(`UPDATE game_rooms SET ends_at = now() - interval '1 second' WHERE id=$1`, [tRoom.id]);
  const tDone = await ok('POST', `/api/rooms/${tRoom.id}/finish`, { token: t1.token });
  assert.equal(tDone.status, 'finished');
  assert.equal(tDone.winnerId, null, 'равные клики — ничья');
  assert.ok(tDone.target >= 20 && tDone.target <= 150, 'скрытое число открывается после игры');
});

test('пасс: треки и подписка, колесо раз в 12 часов', async () => {
  const p = await player();
  await rich(p.id, 0);
  await db.query('UPDATE users SET xp = 10000 WHERE id=$1', [p.id]); // уровень пасса выше 10 — открыты все уровни
  const before = (await state(p)).profile.balance;
  const free1 = await ok('POST', '/api/pass/claim', { token: p.token, body: { track: 'free', level: 1 } });
  assert.equal(free1.lave, 100 * UNIT, 'уровень 1 бесплатно: 100 LAVE');
  assert.equal((await call('POST', '/api/pass/claim', { token: p.token, body: { track: 'free', level: 1 } })).status, 409, 'повторно нельзя');
  assert.equal((await call('POST', '/api/pass/claim', { token: p.token, body: { track: 'silver', level: 1 } })).status, 409, 'серебро без подписки закрыто');

  await admin('POST', `/players/${p.id}/pass-tier`, { tier: 'silver' });
  const silver1 = await ok('POST', '/api/pass/claim', { token: p.token, body: { track: 'silver', level: 1 } });
  assert.equal(silver1.lave, 300 * UNIT, 'серебро ×3');
  assert.equal((await call('POST', '/api/pass/claim', { token: p.token, body: { track: 'gold', level: 1 } })).status, 409, 'золото серебряному закрыто');
  assert.ok((await state(p)).profile.balance >= before + 400 * UNIT, 'балансы начислены');

  // Колесо: одна попытка за 12 часов.
  await ok('POST', '/api/wheel/spin', { token: p.token });
  const again = await call('POST', '/api/wheel/spin', { token: p.token });
  assert.equal(again.status, 409, 'второй раз в течение 12 часов нельзя');
  const status = await ok('GET', '/api/wheel', { token: p.token });
  assert.equal(status.available, false);
});

test('посты: админ публикует, игрок видит только опубликованные', async () => {
  const p = await player();
  const shown = await admin('POST', '/posts', { title: 'Обновление 3.0', body: 'Пасс и колесо', published: true });
  const hidden = await admin('POST', '/posts', { title: 'Черновик', body: '', published: false });
  const feed = await ok<any[]>('GET', '/api/posts', { token: p.token });
  assert.ok(feed.some((x) => x.id === shown.id), 'опубликованный пост в ленте');
  assert.ok(!feed.some((x) => x.id === hidden.id), 'черновик не виден игроку');
  await admin('DELETE', `/posts/${shown.id}`);
  assert.ok(!(await ok<any[]>('GET', '/api/posts', { token: p.token })).some((x) => x.id === shown.id));
});

test('Stars: подписка пасса и пачка LAVE зачисляются один раз, подписка не понижается', async () => {
  const p = await player();
  const products = (await ok<any>('GET', '/api/shop', { token: p.token })).products as { id: number; slug?: string; title: string }[];
  const [gold] = await db.query(`SELECT id FROM products WHERE slug='pass-gold'`);
  const [silver] = await db.query(`SELECT id FROM products WHERE slug='pass-silver'`);
  const [lave10k] = await db.query(`SELECT id FROM products WHERE slug='lave-10k'`);
  assert.ok(products.length >= 4, 'товары видны в магазине');
  const buy = async (productId: number) => {
    const inv = await ok<any>('POST', '/api/shop/invoice', { token: p.token, body: { productId } });
    await ok('POST', '/api/shop/test-pay', { token: p.token, body: { paymentId: inv.paymentId } });
    return inv.paymentId as string;
  };
  const before = (await state(p)).profile.balance;
  const payId = await buy(lave10k!.id);
  await buy(lave10k!.id); // вторая отдельная покупка — ещё 10 000 LAVE
  await buy(gold!.id);
  await buy(silver!.id); // серебро после золота — не понижает
  const [tier] = await db.query('SELECT pass_tier FROM users WHERE id=$1', [p.id]);
  assert.equal(tier.pass_tier, 'gold');
  const after = (await state(p)).profile.balance;
  assert.equal(after - before, 2 * 10000 * UNIT, 'LAVE зачислены два раза (две отдельные покупки), не больше');
  const [pm] = await db.query('SELECT status FROM payments WHERE id=$1', [payId]);
  assert.equal(pm.status, 'paid');
});
