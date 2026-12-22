import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OwnedItem } from '../../../shared/domain.ts';
import { request, haptic } from '../api.ts';
import { ItemCard } from '../components/ui.tsx';
import { lave } from '../format.ts';
import { useStore } from '../store.tsx';

type Mode='dice'|'clicker';
type Room={id:number;mode:Mode;status:string;creatorId:number;opponentId:number|null;creatorNickname:string;opponentNickname:string|null;creatorItem:{name:string;value:number}|null;opponentItem:{name:string;value:number}|null;creatorRoll:number|null;opponentRoll:number|null;creatorClicks:number;opponentClicks:number;startedAt:string|null;endsAt:string|null;winnerId:number|null;rounds:number;isCreator:boolean;myClicks:number;canJoin?:boolean};

export function Pvp({ initialMode = 'dice' }: { initialMode?: Mode }){
  const {state,items,refresh,toast}=useStore();
  const [mode,setMode]=useState<Mode>(initialMode);
  const [rooms,setRooms]=useState<Room[]>([]);
  const [mine,setMine]=useState<Room[]>([]);
  const [selected,setSelected]=useState<number|null>(null);
  const [busy,setBusy]=useState(false);
  const [seconds,setSeconds]=useState(60);
  const [pendingClicks,setPendingClicks]=useState(0);
  const clickQueue=useRef(0);
  const flushing=useRef(false);
  const [filter,setFilter]=useState<'create'|'join'>('join');
  const freeItems=useMemo(()=>state.inventory.filter(x=>!x.bound&&items.has(x.itemId)),[state.inventory,items]);
  const load=useCallback(async()=>{try{const [a,b]=await Promise.all([request<Room[]>('GET','/api/pvp/rooms'),request<Room[]>('GET','/api/pvp/mine')]);setRooms(a);setMine(b);const active=b.find(x=>x.status==='playing'&&x.mode==='clicker');if(active?.endsAt)setSeconds(Math.max(0,Math.ceil((new Date(active.endsAt).getTime()-Date.now())/1000)));}catch{}},[]);
  useEffect(()=>{void load();const t=setInterval(()=>void load(),1500);return()=>clearInterval(t)},[load]);
  const active=mine.find(r=>r.status==='playing'||r.status==='waiting'&&r.isCreator)||null;
  useEffect(()=>{
    if(!active || active.mode!=='clicker' || active.status!=='playing') { clickQueue.current=0; setPendingClicks(0); return; }
    const timer=window.setInterval(async()=>{
      if(flushing.current || clickQueue.current<=0) return;
      const count=Math.min(8,clickQueue.current);
      clickQueue.current-=count; setPendingClicks(clickQueue.current); flushing.current=true;
      try { await request('POST',`/api/pvp/rooms/${active.id}/click`,{count}); void load(); }
      catch { clickQueue.current+=count; setPendingClicks(clickQueue.current); }
      finally { flushing.current=false; }
    },500);
    return ()=>window.clearInterval(timer);
  },[active?.id,active?.mode,active?.status,load]);
  const call=async(path:string,body?:unknown)=>{setBusy(true);try{await request('POST',path,body);await Promise.all([load(),refresh()]);haptic('success');}catch(e){toast((e as Error).message,'error');}finally{setBusy(false)}};
  const create=()=>{if(selected===null){toast('Выбери вещь для ставки','error');return;}void call('/api/pvp/rooms',{mode,userItemId:selected});setFilter('join');};
  const join=(r:Room)=>{if(selected===null){toast('Сначала выбери вещь для ставки','error');return;}void call(`/api/pvp/rooms/${r.id}/join`,{userItemId:selected});};
  const click=()=>{if(active&&seconds>0){clickQueue.current=Math.min(80,clickQueue.current+1);setPendingClicks(clickQueue.current);haptic('light');}};
  return <div className="page games-page">
    <h1>Игры</h1><p className="lead">Ставь вещи против других игроков. Победитель забирает обе ставки.</p>
    <div className="game-modes"><button className={mode==='dice'?'active':''} onClick={()=>setMode('dice')}>🎲 Кости</button><button className={mode==='clicker'?'active':''} onClick={()=>setMode('clicker')}>⚡ Кликер</button></div>
    {active&&<section className="panel pvp-active"><div className="pvp-title"><b>{active.mode==='dice'?'Комната · Кости':'Комната · Кликер'}</b><span>{active.status==='waiting'?'Ожидаем соперника':'Матч идёт'}</span></div>
      <div className="pvp-versus"><div><small>{active.creatorNickname}</small><b>{active.creatorItem?.name??'Ставка'}</b>{active.mode==='dice'&&<strong>{active.creatorRoll??'?'}</strong>}{active.mode==='clicker'&&<strong>{active.creatorClicks+(active.isCreator?pendingClicks:0)}</strong>}</div><i>VS</i><div><small>{active.opponentNickname??'Поиск игрока'}</small><b>{active.opponentItem?.name??'Ожидаем ставку'}</b>{active.mode==='dice'&&<strong>{active.opponentRoll??'?'}</strong>}{active.mode==='clicker'&&<strong>{active.opponentClicks+(!active.isCreator?pendingClicks:0)}</strong>}</div></div>
      {active.status==='playing'&&active.mode==='dice'&&<button className="btn primary wide" disabled={busy||(active.isCreator?active.creatorRoll!==null:active.opponentRoll!==null)} onClick={()=>void call(`/api/pvp/rooms/${active.id}/roll`)}>Бросить кубик</button>}
      {active.status==='playing'&&active.mode==='clicker'&&<><div className="clicker-time">{seconds} сек.</div><button className="btn primary wide clicker-button" disabled={busy||seconds<=0} onClick={click}>КЛИКАТЬ!</button><small className="hint">Твои клики: {active.myClicks+pendingClicks} · Счёт соперника обновляется автоматически</small>{seconds===0&&<button className="btn wide" disabled={busy} onClick={()=>void call(`/api/pvp/rooms/${active.id}/finish`)}>Завершить раунд</button>}</>}
      {active.status==='waiting'&&<><p className="hint">Комната создана. Ждём второго игрока…</p><button className="btn wide" disabled={busy} onClick={()=>void call(`/api/pvp/rooms/${active.id}/cancel`)}>Отменить комнату</button></>}
    </section>}
    <div className="panel pvp-create"><h3>{filter==='join'?'Открытые комнаты':'Создать комнату'}</h3><div className="pvp-tabs"><button className={filter==='join'?'active':''} onClick={()=>setFilter('join')}>Найти игру</button><button className={filter==='create'?'active':''} onClick={()=>setFilter('create')}>Создать</button></div>
      {filter==='create'&&<><p className="hint">Режим: {mode==='dice'?'Кости':'Кликер · 60 секунд'}</p><div className="grid">{freeItems.map((o:OwnedItem)=><ItemCard key={o.id} item={items.get(o.itemId)!} note={`${lave(items.get(o.itemId)!.baseValue)} LAVE`} selected={selected===o.id} onClick={()=>setSelected(o.id)}/>)}</div><button className="btn primary wide" disabled={busy||selected===null} onClick={create}>Создать комнату</button></>}
      {filter==='join'&&<><div className="grid">{freeItems.map((o:OwnedItem)=><ItemCard key={o.id} item={items.get(o.itemId)!} note={`${lave(items.get(o.itemId)!.baseValue)} LAVE`} selected={selected===o.id} onClick={()=>setSelected(o.id)}/>)}</div><p className="hint">Выбери свою вещь, затем присоединяйся к комнате.</p>{rooms.filter(r=>r.status==='waiting'&&r.canJoin).map(r=><div className="room-row" key={r.id}><div><b>{r.creatorNickname}</b><small>{r.mode==='dice'?'🎲 Кости':'⚡ Кликер'} · {r.creatorItem?.name}</small></div><button className="btn primary" disabled={busy||selected===null} onClick={()=>join(r)}>Играть</button></div>)}{rooms.filter(r=>r.status==='waiting'&&r.canJoin).length===0&&<p className="empty">Свободных комнат пока нет. Создай свою!</p>}</>}
    </div>
    {mine.some(r=>r.status==='finished')&&<section className="panel"><b>Последний результат</b>{mine.filter(r=>r.status==='finished').slice(0,3).map(r=><p key={r.id} className="hint">{r.winnerId===null?'Ничья':r.winnerId===state.profile.id?'Ты победил — обе вещи твои!':'Победил соперник'} · {r.mode==='dice'?'Кости':'Кликер'}</p>)}</section>}
  </div>;
}
