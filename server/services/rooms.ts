import { randomInt } from 'node:crypto';
import type { Db, Queryable, Row } from '../db/index.ts';
import { AppError, bad, conflict } from '../lib/util.ts';
import { changeBalance, lockUser } from './account.ts';

/**
 * Комнаты мини-игр «Кости» и «Таппер» на 2–6 игроков.
 * Каждый игрок ставит вещь и (необязательно) LAVE. Деньги и вещи переходят только здесь, на сервере.
 * Суммы — в милли-LAVE (как и в остальном проекте).
 */
export type RoomGame = 'dice' | 'tapper';
const DURATIONS = [15, 30, 60] as const;
// Диапазон скрытого числа для таппера: чем дольше раунд, тем больше кликов.
const TARGET_RANGE: Record<number, [number, number]> = { 15: [20, 150], 30: [50, 300], 60: [100, 600] };

const isActiveRoom = "r.status IN ('waiting','playing')";

async function loadRoom(q: Queryable, roomId: number, lock = false): Promise<Row> {
  const [room] = await q.query(`SELECT * FROM game_rooms WHERE id=$1${lock ? ' FOR UPDATE' : ''}`, [roomId]);
  if (!room) throw new AppError(404, 'room_not_found', 'Комната не найдена');
  return room;
}

async function loadPlayers(q: Queryable, roomId: number): Promise<Row[]> {
  return q.query(`SELECT p.*, u.nickname, i.name item_name, i.base_value item_value, ui.item_id
    FROM game_room_players p
    JOIN users u ON u.id=p.user_id
    JOIN user_items ui ON ui.id=p.user_item_id
    JOIN items i ON i.id=ui.item_id
    WHERE p.room_id=$1 ORDER BY p.seat`, [roomId]);
}

/** Вещь свободна: своя, не привязана, не надета и не стоит в другой активной комнате. */
async function assertFreeItem(q: Queryable, userId: number, userItemId: number) {
  const [item] = await q.query('SELECT id FROM user_items WHERE id=$1 AND user_id=$2 AND bound=false FOR UPDATE', [userItemId, userId]);
  if (!item) throw bad('Эта вещь недоступна для ставки');
  const [locked] = await q.query(`SELECT 1 FROM game_room_players p JOIN game_rooms r ON r.id=p.room_id
    WHERE ${isActiveRoom} AND p.user_item_id=$1 LIMIT 1`, [userItemId]);
  if (locked) throw bad('Эта вещь уже стоит в другой комнате');
  const [equipped] = await q.query(`SELECT 1 FROM outfits o CROSS JOIN LATERAL jsonb_each_text(o.slots) e
    WHERE o.user_id=$1 AND e.value ~ '^[0-9]+$' AND e.value::bigint=$2 LIMIT 1`, [userId, userItemId]);
  if (equipped) throw bad('Сначала сними вещь с аутфита');
}

/** Списываем ставку LAVE у игрока. Баланс блокируется здесь же. */
async function takeStake(q: Queryable, userId: number, stake: number, roomId: number) {
  if (stake <= 0) return;
  const { user } = await lockUser(q, userId);
  await changeBalance(q, user, -stake, 'room_stake', { roomId });
}

/** Возврат ставок всем игрокам (отмена или ничья в таппере). Блокируем по возрастанию id. */
async function refundAll(q: Queryable, roomId: number, players: Row[]) {
  const ordered = [...players].filter((p) => Number(p.stake) > 0).sort((a, b) => Number(a.user_id) - Number(b.user_id));
  for (const p of ordered) {
    const { user } = await lockUser(q, Number(p.user_id));
    await changeBalance(q, user, Number(p.stake), 'room_refund', { roomId });
  }
}

/** Победитель забирает все вещи и все ставки. */
async function settleTo(q: Queryable, roomId: number, winnerId: number, players: Row[]) {
  // Вещь не удаляется, а переходит победителю: id остаётся, и ссылка из game_room_players продолжает работать.
  for (const p of players) {
    const [moved] = await q.query(`UPDATE user_items SET user_id=$2, source='pvp', source_label='Победа в комнате' WHERE id=$1 RETURNING id`, [p.user_item_id, winnerId]);
    if (!moved) throw bad('Ставка уже недоступна');
  }
  const pot = players.reduce((sum, p) => sum + Number(p.stake), 0);
  if (pot > 0) {
    const { user } = await lockUser(q, winnerId);
    await changeBalance(q, user, pot, 'room_win', { roomId });
  }
  await q.query(`UPDATE game_rooms SET status='finished', winner_id=$2, finished_at=now() WHERE id=$1`, [roomId, winnerId]);
}

async function startRoom(q: Queryable, room: Row) {
  if (room.game === 'tapper') {
    const [lo, hi] = TARGET_RANGE[Number(room.duration_sec)]!;
    const target = lo + randomInt(hi - lo + 1);
    await q.query(`UPDATE game_rooms SET status='playing', started_at=now(), ends_at=now()+make_interval(secs => duration_sec), target=$2 WHERE id=$1`, [room.id, target]);
  } else {
    await q.query(`UPDATE game_rooms SET status='playing', started_at=now() WHERE id=$1`, [room.id]);
  }
}

// ——— Создание, вход, выход ———

export async function createRoom(db: Db, userId: number, input: { game: RoomGame; maxPlayers: number; stake: number; durationSec?: number; userItemId: number }) {
  if (input.game === 'tapper' && !DURATIONS.includes(input.durationSec as 15 | 30 | 60)) throw bad('Выбери 15, 30 или 60 секунд');
  if (!Number.isInteger(input.stake) || input.stake < 0 || input.stake > 1_000_000_000_000) throw bad('Некорректная ставка');
  if (!Number.isInteger(input.maxPlayers) || input.maxPlayers < 2 || input.maxPlayers > 6) throw bad('В комнате от 2 до 6 игроков');
  const duration = input.game === 'tapper' ? input.durationSec! : null;
  const id = await db.tx(async (q) => {
    await assertFreeItem(q, userId, input.userItemId);
    const [room] = await q.query<{ id: number }>(`INSERT INTO game_rooms(game,max_players,stake,duration_sec,creator_id)
      VALUES($1,$2,$3,$4,$5) RETURNING id`, [input.game, input.maxPlayers, input.stake, duration, userId]);
    const roomId = Number(room.id);
    await takeStake(q, userId, input.stake, roomId);
    await q.query(`INSERT INTO game_room_players(room_id,user_id,user_item_id,seat,stake) VALUES($1,$2,$3,0,$4)`, [roomId, userId, input.userItemId, input.stake]);
    return roomId;
  });
  return roomView(db, id, userId);
}

export async function joinRoom(db: Db, userId: number, roomId: number, userItemId: number) {
  await db.tx(async (q) => {
    const room = await loadRoom(q, roomId, true);
    if (room.status !== 'waiting') throw conflict('Комната уже началась или закрыта');
    const players = await loadPlayers(q, roomId);
    if (players.some((p) => Number(p.user_id) === userId)) throw bad('Ты уже в этой комнате');
    if (players.length >= Number(room.max_players)) throw bad('В комнате нет мест');
    await assertFreeItem(q, userId, userItemId);
    await takeStake(q, userId, Number(room.stake), roomId);
    await q.query(`INSERT INTO game_room_players(room_id,user_id,user_item_id,seat,stake) VALUES($1,$2,$3,$4,$5)`,
      [roomId, userId, userItemId, players.length, room.stake]);
    if (players.length + 1 === Number(room.max_players)) await startRoom(q, room);
  });
  return roomView(db, roomId, userId);
}

export async function startGame(db: Db, userId: number, roomId: number) {
  await db.tx(async (q) => {
    const room = await loadRoom(q, roomId, true);
    if (Number(room.creator_id) !== userId) throw bad('Начать игру может только создатель');
    if (room.status !== 'waiting') throw conflict('Игра уже идёт');
    const players = await loadPlayers(q, roomId);
    if (players.length < 2) throw bad('Нужно минимум два игрока');
    await startRoom(q, room);
  });
  return roomView(db, roomId, userId);
}

export async function leaveRoom(db: Db, userId: number, roomId: number) {
  await db.tx(async (q) => {
    const room = await loadRoom(q, roomId, true);
    if (room.status !== 'waiting') throw conflict('Выйти можно только до начала игры');
    if (Number(room.creator_id) === userId) throw bad('Создатель отменяет комнату, а не выходит из неё');
    const [me] = await q.query('SELECT * FROM game_room_players WHERE room_id=$1 AND user_id=$2', [roomId, userId]);
    if (!me) throw bad('Тебя нет в этой комнате');
    await q.query('DELETE FROM game_room_players WHERE room_id=$1 AND user_id=$2', [roomId, userId]);
    await refundAll(q, roomId, [me]);
  });
  return { ok: true };
}

export async function cancelRoom(db: Db, userId: number, roomId: number) {
  await db.tx(async (q) => {
    const room = await loadRoom(q, roomId, true);
    if (Number(room.creator_id) !== userId || room.status !== 'waiting') throw bad('Эту комнату нельзя отменить');
    const players = await loadPlayers(q, roomId);
    await refundAll(q, roomId, players);
    await q.query(`UPDATE game_rooms SET status='cancelled', finished_at=now() WHERE id=$1`, [roomId]);
  });
  return { ok: true };
}

// ——— Игра ———

export async function rollDice(db: Db, userId: number, roomId: number) {
  await db.tx(async (q) => {
    const room = await loadRoom(q, roomId, true);
    if (room.game !== 'dice' || room.status !== 'playing') throw bad('Комната недоступна');
    const players = await loadPlayers(q, roomId);
    const me = players.find((p) => Number(p.user_id) === userId);
    if (!me || !me.active || me.roll !== null) throw bad('Ты уже бросил или выбыл');
    await q.query('UPDATE game_room_players SET roll=$3 WHERE room_id=$1 AND user_id=$2', [roomId, userId, randomInt(1, 7)]);
    const fresh = await loadPlayers(q, roomId);
    const alive = fresh.filter((p) => p.active);
    if (alive.some((p) => p.roll === null)) return;
    // Все живые бросили: максимум выигрывает. Ничья — выбывают все, кроме тех, у кого максимум.
    const top = Math.max(...alive.map((p) => Number(p.roll)));
    const winners = alive.filter((p) => Number(p.roll) === top);
    if (winners.length === 1) {
      await settleTo(q, roomId, Number(winners[0]!.user_id), fresh);
      return;
    }
    for (const p of alive) {
      if (Number(p.roll) === top) await q.query('UPDATE game_room_players SET roll=NULL WHERE room_id=$1 AND user_id=$2', [roomId, p.user_id]);
      else await q.query('UPDATE game_room_players SET active=false WHERE room_id=$1 AND user_id=$2', [roomId, p.user_id]);
    }
    await q.query('UPDATE game_rooms SET round=round+1 WHERE id=$1', [roomId]);
  });
  return roomView(db, roomId, userId);
}

export async function clickRoom(db: Db, userId: number, roomId: number, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > 8) throw bad('Некорректная серия кликов');
  await db.tx(async (q) => {
    const room = await loadRoom(q, roomId, true);
    if (room.game !== 'tapper' || room.status !== 'playing') throw bad('Раунд недоступен');
    if (new Date(room.ends_at).getTime() <= Date.now()) throw bad('Время раунда закончилось');
    await q.query('UPDATE game_room_players SET clicks=LEAST(clicks+$3,100000) WHERE room_id=$1 AND user_id=$2', [roomId, userId, count]);
  });
  return roomView(db, roomId, userId);
}

/** Завершить таппер: ближе всех к скрытому числу побеждает. Равное расстояние — ничья, ставки возвращаются. */
export async function finishTapper(db: Db, userId: number, roomId: number) {
  await db.tx(async (q) => {
    const room = await loadRoom(q, roomId, true);
    if (room.game !== 'tapper' || room.status !== 'playing') throw bad('Раунд недоступен');
    if (new Date(room.ends_at).getTime() > Date.now()) throw bad('Раунд ещё идёт');
    const players = await loadPlayers(q, roomId);
    if (!players.some((p) => Number(p.user_id) === userId)) throw bad('Ты не участвуешь в этой комнате');
    const dist = (p: Row) => Math.abs(Number(p.clicks) - Number(room.target));
    const best = Math.min(...players.map(dist));
    const winners = players.filter((p) => dist(p) === best);
    if (winners.length === 1) {
      await settleTo(q, roomId, Number(winners[0]!.user_id), players);
    } else {
      await refundAll(q, roomId, players);
      await q.query(`UPDATE game_rooms SET status='finished', finished_at=now() WHERE id=$1`, [roomId]);
    }
  });
  return roomView(db, roomId, userId);
}

// ——— Просмотр ———

async function roomView(db: Db, roomId: number, userId: number) {
  const room = await loadRoom(db, roomId);
  const players = await loadPlayers(db, roomId);
  const me = players.find((p) => Number(p.user_id) === userId) ?? null;
  const finished = room.status === 'finished' || room.status === 'cancelled';
  return {
    id: Number(room.id), game: room.game as RoomGame, status: room.status, maxPlayers: Number(room.max_players),
    stake: Number(room.stake), durationSec: room.duration_sec == null ? null : Number(room.duration_sec),
    round: Number(room.round), creatorId: Number(room.creator_id), isCreator: Number(room.creator_id) === userId,
    winnerId: room.winner_id == null ? null : Number(room.winner_id),
    endsAt: room.ends_at, startedAt: room.started_at,
    // Скрытое число видно только после окончания игры.
    target: finished && room.target != null ? Number(room.target) : null,
    players: players.map((p) => ({
      userId: Number(p.user_id), nickname: p.nickname, seat: Number(p.seat), active: !!p.active,
      roll: p.roll == null ? null : Number(p.roll), clicks: Number(p.clicks),
      item: { name: p.item_name, value: Number(p.item_value) }, stake: Number(p.stake),
    })),
    me: me ? { joined: true, active: !!me.active, roll: me.roll == null ? null : Number(me.roll), clicks: Number(me.clicks) } : { joined: false, active: false, roll: null, clicks: 0 },
    canJoin: room.status === 'waiting' && !me && players.length < Number(room.max_players),
  };
}

export async function listRooms(db: Db, userId: number) {
  const rows = await db.query(`SELECT r.id FROM game_rooms r WHERE ${isActiveRoom} AND r.status='waiting' ORDER BY r.created_at DESC LIMIT 50`);
  return Promise.all(rows.map((r) => roomView(db, Number(r.id), userId)));
}

export async function myRooms(db: Db, userId: number) {
  const rows = await db.query(`SELECT r.id FROM game_rooms r JOIN game_room_players p ON p.room_id=r.id
    WHERE p.user_id=$1 AND (r.status IN ('waiting','playing') OR (r.status='finished' AND r.finished_at > now()-interval '1 day'))
    ORDER BY r.created_at DESC LIMIT 20`, [userId]);
  return Promise.all(rows.map((r) => roomView(db, Number(r.id), userId)));
}
