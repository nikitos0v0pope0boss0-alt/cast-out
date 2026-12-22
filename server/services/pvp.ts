import type { Db, Queryable } from '../db/types.ts';
import { bad, AppError } from '../lib/util.ts';

const active = "status IN ('waiting','playing')";
const roomView = (r: any, userId: number) => ({
  id: Number(r.id), mode: r.mode, status: r.status,
  creatorId: Number(r.creator_id), opponentId: r.opponent_id == null ? null : Number(r.opponent_id),
  creatorNickname: r.creator_nickname, opponentNickname: r.opponent_nickname,
  creatorItem: r.creator_item_name ? { name: r.creator_item_name, value: Number(r.creator_item_value) } : null,
  opponentItem: r.opponent_item_name ? { name: r.opponent_item_name, value: Number(r.opponent_item_value) } : null,
  creatorRoll: r.creator_roll, opponentRoll: r.opponent_roll,
  creatorClicks: Number(r.creator_clicks), opponentClicks: Number(r.opponent_clicks),
  startedAt: r.started_at, endsAt: r.ends_at, winnerId: r.winner_id == null ? null : Number(r.winner_id),
  rounds: Number(r.rounds), isCreator: Number(r.creator_id) === userId,
  myClicks: Number(r.creator_id) === userId ? Number(r.creator_clicks) : Number(r.opponent_clicks),
});

async function getRoom(q: Queryable, roomId: number, userId: number) {
  const [r] = await q.query(`SELECT p.*, uc.nickname creator_nickname, uo.nickname opponent_nickname,
    ic.name creator_item_name, ic.base_value creator_item_value,
    io.name opponent_item_name, io.base_value opponent_item_value
    FROM pvp_rooms p JOIN users uc ON uc.id=p.creator_id
    LEFT JOIN users uo ON uo.id=p.opponent_id
    LEFT JOIN user_items uic ON uic.id=p.creator_item_id LEFT JOIN items ic ON ic.id=uic.item_id
    LEFT JOIN user_items uio ON uio.id=p.opponent_item_id LEFT JOIN items io ON io.id=uio.item_id
    WHERE p.id=$1 AND (p.creator_id=$2 OR p.opponent_id=$2)`, [roomId,userId]);
  if (!r) throw new AppError(404,'room_not_found','Комната не найдена');
  return roomView(r,userId);
}

async function assertFreeItem(q: Queryable, userId: number, itemId: number) {
  const [item] = await q.query(`SELECT id FROM user_items WHERE id=$1 AND user_id=$2 AND bound=false FOR UPDATE`, [itemId,userId]);
  if (!item) throw bad('Эта вещь недоступна для ставки');
  const [locked] = await q.query(`SELECT 1 FROM pvp_rooms WHERE ${active} AND (creator_item_id=$1 OR opponent_item_id=$1)`, [itemId]);
  if (locked) throw bad('Эта вещь уже выставлена в другой комнате');
  const [equipped] = await q.query(`SELECT 1 FROM outfits o CROSS JOIN LATERAL jsonb_each_text(o.slots) e WHERE o.user_id=$1 AND e.value ~ '^[0-9]+$' AND e.value::bigint=$2 LIMIT 1`, [userId,itemId]);
  if (equipped) throw bad('Сначала сними вещь с аутфита');
}

export async function listRooms(db: Db, userId: number) {
  const rows = await db.query(`SELECT p.*, uc.nickname creator_nickname, uo.nickname opponent_nickname,
    ic.name creator_item_name, ic.base_value creator_item_value,
    io.name opponent_item_name, io.base_value opponent_item_value
    FROM pvp_rooms p JOIN users uc ON uc.id=p.creator_id LEFT JOIN users uo ON uo.id=p.opponent_id
    LEFT JOIN user_items uic ON uic.id=p.creator_item_id LEFT JOIN items ic ON ic.id=uic.item_id
    LEFT JOIN user_items uio ON uio.id=p.opponent_item_id LEFT JOIN items io ON io.id=uio.item_id
    WHERE p.status IN ('waiting','playing') ORDER BY p.created_at DESC LIMIT 50`);
  return rows.map((r) => ({...roomView(r,userId), canJoin:r.status==='waiting' && Number(r.creator_id)!==userId}));
}

export async function createRoom(db: Db,userId: number,mode:'dice'|'clicker',itemId:number) {
  const id = await db.tx(async q => {
    await assertFreeItem(q,userId,itemId);
    const [r] = await q.query<{id:number}>(`INSERT INTO pvp_rooms(mode,creator_id,creator_item_id) VALUES($1,$2,$3) RETURNING id`,[mode,userId,itemId]);
    return Number(r.id);
  });
  return getRoom(db,id,userId);
}

export async function joinRoom(db: Db,userId:number,roomId:number,itemId:number) {
  await db.tx(async q => {
    const [r] = await q.query(`SELECT * FROM pvp_rooms WHERE id=$1 FOR UPDATE`,[roomId]);
    if (!r || r.status!=='waiting') throw bad('Комната уже занята или закрыта');
    if (Number(r.creator_id)===userId) throw bad('Нельзя играть самому с собой');
    await assertFreeItem(q,userId,itemId);
    const [a] = await q.query(`SELECT id FROM users WHERE id=$1 FOR UPDATE`,[r.creator_id]);
    if (!a) throw bad('Создатель комнаты недоступен');
    await q.query(`UPDATE pvp_rooms SET opponent_id=$2, opponent_item_id=$3, status='playing', started_at=now(), ends_at=CASE WHEN mode='clicker' THEN now()+interval '60 seconds' ELSE NULL END WHERE id=$1`,[roomId,userId,itemId]);
  });
  return getRoom(db,roomId,userId);
}

async function settle(q: Queryable,roomId:number,winnerId:number,loserItemId:number) {
  const [lost] = await q.query(`DELETE FROM user_items WHERE id=$1 RETURNING item_id`,[loserItemId]);
  if (!lost) throw bad('Ставка уже недоступна');
  await q.query(`INSERT INTO user_items(user_id,item_id,source,source_label) VALUES($1,$2,'pvp','Победа в PvP')`,[winnerId,lost.item_id]);
  await q.query(`UPDATE pvp_rooms SET winner_id=$2,status='finished',finished_at=now() WHERE id=$1`,[roomId,winnerId]);
}

export async function rollDice(db:Db,userId:number,roomId:number) {
  await db.tx(async q=>{
    const [r]=await q.query(`SELECT * FROM pvp_rooms WHERE id=$1 FOR UPDATE`,[roomId]);
    if(!r || r.status!=='playing' || r.mode!=='dice' || ![Number(r.creator_id),Number(r.opponent_id)].includes(userId)) throw bad('Комната недоступна');
    if(r.creator_roll!==null && r.opponent_roll!==null) throw bad('Раунд уже завершён');
    const roll=Math.floor(Math.random()*6)+1;
    if(Number(r.creator_id)===userId) await q.query(`UPDATE pvp_rooms SET creator_roll=$2 WHERE id=$1`,[roomId,roll]);
    else await q.query(`UPDATE pvp_rooms SET opponent_roll=$2 WHERE id=$1`,[roomId,roll]);
    const [fresh]=await q.query(`SELECT * FROM pvp_rooms WHERE id=$1`,[roomId]);
    if(fresh.creator_roll!==null && fresh.opponent_roll!==null){
      if(fresh.creator_roll===fresh.opponent_roll) await q.query(`UPDATE pvp_rooms SET creator_roll=NULL,opponent_roll=NULL,rounds=rounds+1 WHERE id=$1`,[roomId]);
      else if(fresh.creator_roll>fresh.opponent_roll) await settle(q,roomId,Number(fresh.creator_id),Number(fresh.opponent_item_id));
      else await settle(q,roomId,Number(fresh.opponent_id),Number(fresh.creator_item_id));
    }
  });
  return getRoom(db,roomId,userId);
}

export async function clickRoom(db:Db,userId:number,roomId:number,count:number) {
  if (!Number.isInteger(count) || count < 1 || count > 8) throw bad('Некорректная серия кликов');
  await db.tx(async q=>{
    const [r]=await q.query(`SELECT * FROM pvp_rooms WHERE id=$1 FOR UPDATE`,[roomId]);
    if(!r || r.mode!=='clicker' || r.status!=='playing' || ![Number(r.creator_id),Number(r.opponent_id)].includes(userId)) throw bad('Раунд недоступен');
    if(new Date(r.ends_at).getTime()<=Date.now()) throw bad('Время раунда закончилось');
    const col=Number(r.creator_id)===userId?'creator_clicks':'opponent_clicks';
    await q.query(`UPDATE pvp_rooms SET ${col}=LEAST(${col}+$2,100000) WHERE id=$1`,[roomId,count]);
  });
  return getRoom(db,roomId,userId);
}

export async function finishClicker(db:Db,userId:number,roomId:number) {
  await db.tx(async q=>{
    const [r]=await q.query(`SELECT * FROM pvp_rooms WHERE id=$1 FOR UPDATE`,[roomId]);
    if(!r || r.mode!=='clicker' || r.status!=='playing' || ![Number(r.creator_id),Number(r.opponent_id)].includes(userId)) throw bad('Раунд недоступен');
    if(new Date(r.ends_at).getTime()>Date.now()) throw bad('Раунд ещё идёт');
    if(r.creator_clicks===r.opponent_clicks) {
      await q.query(`UPDATE pvp_rooms SET status='finished',finished_at=now(),winner_id=NULL WHERE id=$1`,[roomId]);
    } else if(r.creator_clicks>r.opponent_clicks) await settle(q,roomId,Number(r.creator_id),Number(r.opponent_item_id));
    else await settle(q,roomId,Number(r.opponent_id),Number(r.creator_item_id));
  });
  return getRoom(db,roomId,userId);
}

export async function myRooms(db:Db,userId:number) {
  const rows=await db.query(`SELECT id FROM pvp_rooms WHERE (creator_id=$1 OR opponent_id=$1) AND (status IN ('waiting','playing') OR (status='finished' AND finished_at > now()-interval '1 day')) ORDER BY created_at DESC LIMIT 10`,[userId]);
  return Promise.all(rows.map(r=>getRoom(db,Number(r.id),userId)));
}

export async function cancelRoom(db:Db,userId:number,roomId:number) {
  await db.tx(async q=>{
    const [r]=await q.query(`SELECT * FROM pvp_rooms WHERE id=$1 FOR UPDATE`,[roomId]);
    if(!r || Number(r.creator_id)!==userId || r.status!=='waiting') throw bad('Эту комнату нельзя отменить');
    await q.query(`UPDATE pvp_rooms SET status='cancelled',finished_at=now() WHERE id=$1`,[roomId]);
  });
  return {ok:true};
}
