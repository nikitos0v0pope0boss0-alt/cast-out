import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UNIT } from '../../../shared/domain.ts';
import { haptic, request } from '../api.ts';
import { ItemImage } from '../components/ui.tsx';
import { lave } from '../format.ts';
import { useStore } from '../store.tsx';

type Game = 'dice' | 'tapper';
interface RoomPlayer { userId: number; nickname: string; seat: number; active: boolean; roll: number | null; clicks: number; item: { name: string; value: number }; stake: number }
interface Room {
  id: number; game: Game; status: 'waiting' | 'playing' | 'finished' | 'cancelled'; maxPlayers: number; stake: number; durationSec: number | null;
  round: number; creatorId: number; isCreator: boolean; winnerId: number | null; endsAt: string | null; target: number | null;
  players: RoomPlayer[]; me: { joined: boolean; active: boolean; roll: number | null; clicks: number }; canJoin: boolean;
}

const TITLE: Record<Game, string> = { dice: 'Кости', tapper: 'Таппер' };

/** Экран комнат: список, создание, вход и сама игра. Все результаты считает сервер. */
export function Rooms({ game }: { game: Game }) {
  const { state, items, refresh, toast } = useStore();
  const [lobby, setLobby] = useState<Room[]>([]);
  const [mine, setMine] = useState<Room[]>([]);
  const [busy, setBusy] = useState(false);
  const [pickItem, setPickItem] = useState<number | null>(null);
  const [maxPlayers, setMaxPlayers] = useState(2);
  const [stakeLave, setStakeLave] = useState(0);
  const [duration, setDuration] = useState<15 | 30 | 60>(30);
  const [creating, setCreating] = useState(false);
  const [now, setNow] = useState(Date.now());
  const pending = useRef(0);
  const flushing = useRef(false);
  const [localClicks, setLocalClicks] = useState(0);

  const freeItems = useMemo(() => state.inventory.filter((x) => !x.bound && items.has(x.itemId)), [state.inventory, items]);
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([request<Room[]>('GET', '/api/rooms'), request<Room[]>('GET', '/api/rooms/mine')]);
      setLobby(a.filter((r) => r.game === game)); setMine(b.filter((r) => r.game === game));
    } catch { /* сеть подождёт */ }
  }, [game]);
  useEffect(() => { void load(); const t = setInterval(() => { void load(); setNow(Date.now()); }, 1500); return () => clearInterval(t); }, [load]);

  const room = mine.find((r) => r.status === 'playing') ?? mine.find((r) => r.status === 'waiting') ?? null;
  const finished = mine.find((r) => r.status === 'finished' && r.id !== room?.id) ?? null;

  const call = async (path: string, body?: unknown, method: 'POST' | 'GET' = 'POST') => {
    if (busy) return;
    setBusy(true);
    try { const r = await request<Room>(method, path, body); await refresh(); await load(); haptic('light'); return r; }
    catch (e) { toast((e as Error).message, 'error'); await load(); }
    finally { setBusy(false); }
  };

  const create = async () => {
    if (pickItem === null) return toast('Выбери вещь для ставки', 'error');
    const r = await call('/api/rooms', { game, maxPlayers, stake: Math.round(stakeLave * UNIT), durationSec: game === 'tapper' ? duration : undefined, userItemId: pickItem });
    if (r) { setCreating(false); setPickItem(null); }
  };
  const join = async (r: Room) => {
    if (pickItem === null) return toast('Выбери вещь для ставки', 'error');
    await call(`/api/rooms/${r.id}/join`, { userItemId: pickItem });
    setPickItem(null);
  };

  // Таппер: клики копятся и уходят на сервер пачками.
  const tapping = room?.game === 'tapper' && room.status === 'playing';
  useEffect(() => {
    if (!tapping) return;
    const timer = window.setInterval(async () => {
      if (flushing.current || pending.current <= 0 || !room) return;
      flushing.current = true;
      const count = Math.min(8, pending.current);
      pending.current -= count;
      try { await request('POST', `/api/rooms/${room.id}/click`, { count }); }
      catch { pending.current += count; }
      finally { flushing.current = false; setLocalClicks(pending.current); }
    }, 250);
    return () => window.clearInterval(timer);
  }, [tapping, room?.id]);
  const click = () => { pending.current += 1; setLocalClicks(pending.current); haptic('light'); };

  const secondsLeft = room?.endsAt ? Math.max(0, Math.ceil((new Date(room.endsAt).getTime() - now) / 1000)) : 0;

  return (
    <div className="page rooms">
      <h1>{TITLE[game]}</h1>
      <p className="lead">{game === 'dice' ? 'Два и больше игроков бросают кубики. У кого больше — забирает ставки и вещи. Ничья — выбывают не-победители.' : 'Угадай скрытое число: накликай ближе всех. Побеждает тот, кто ближе.'}</p>

      {room && <section className="panel room-live">
        <div className="pvp-title"><b>Комната #{room.id}</b><span>{room.status === 'waiting' ? `Ждём игроков ${room.players.length}/${room.maxPlayers}` : room.game === 'dice' ? `Раунд ${room.round}` : secondsLeft > 0 ? `${secondsLeft} сек.` : 'Время вышло'}</span></div>
        <div className="seats">{room.players.map((p) => <div key={p.userId} className={`seat${p.active ? '' : ' out'}`}>
          <small>{p.nickname}</small><b>{p.item.name}</b>
          {room.game === 'dice' && <strong>{p.roll ?? (p.active ? '…' : 'выбыл')}</strong>}
          {room.game === 'tapper' && <strong>{p.clicks}</strong>}
          {p.stake > 0 && <em>+{lave(p.stake)}</em>}
        </div>)}</div>
        {room.game === 'tapper' && <div className="hidden-board" aria-label="Скрытое число">{room.status === 'finished' ? room.target : '???'}</div>}

        {room.status === 'waiting' && <>
          {room.isCreator && <button type="button" className="btn primary wide" disabled={busy || room.players.length < 2} onClick={() => call(`/api/rooms/${room.id}/start`)}>Начать игру</button>}
          {room.isCreator ? <button type="button" className="btn wide" disabled={busy} onClick={() => call(`/api/rooms/${room.id}/cancel`)}>Отменить и вернуть ставки</button>
            : <button type="button" className="btn wide" disabled={busy} onClick={() => call(`/api/rooms/${room.id}/leave`)}>Выйти и вернуть ставку</button>}
        </>}

        {room.status === 'playing' && room.game === 'dice' && room.me.active && room.me.roll === null &&
          <button type="button" className="btn primary wide" disabled={busy} onClick={() => call(`/api/rooms/${room.id}/roll`)}>Бросить кубик</button>}

        {tapping && <>
          <button type="button" className="btn primary wide clicker-button" disabled={secondsLeft <= 0} onClick={click}>КЛИКАТЬ! <small>{room.me.clicks + localClicks}</small></button>
          {secondsLeft <= 0 && <button type="button" className="btn wide" disabled={busy} onClick={() => call(`/api/rooms/${room.id}/finish`)}>Подвести итог</button>}
        </>}

        {room.status === 'finished' && <p className="hint">{room.winnerId === null ? 'Ничья — ставки возвращены' : room.winnerId === state.profile.id ? 'Ты победил — вещи и ставки твои!' : 'Победил соперник'}</p>}
      </section>}

      {!room && finished && <p className="hint">Последняя игра: {finished.winnerId === state.profile.id ? 'победа' : finished.winnerId === null ? 'ничья' : 'поражение'}</p>}

      {!room && !creating && <div className="room-actions">
        <button type="button" className="btn primary wide" data-test="create-room" onClick={() => setCreating(true)}>Создать комнату</button>
      </div>}

      {!room && creating && <section className="panel">
        <b>Новая комната</b>
        <label className="field">Игроков
          <select value={maxPlayers} onChange={(e) => setMaxPlayers(Number(e.target.value))}>{[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}</select>
        </label>
        <label className="field">Ставка LAVE (необязательно)
          <input type="number" min={0} step={1} value={stakeLave} onChange={(e) => setStakeLave(Math.max(0, Number(e.target.value) || 0))} />
        </label>
        {game === 'tapper' && <label className="field">Время раунда
          <select value={duration} onChange={(e) => setDuration(Number(e.target.value) as 15 | 30 | 60)}><option value={15}>15 сек.</option><option value={30}>30 сек.</option><option value={60}>60 сек.</option></select>
        </label>}
        <ItemPicker items={freeItems} selected={pickItem} onPick={setPickItem} />
        <div className="actions"><button type="button" className="btn" onClick={() => setCreating(false)}>Назад</button>
          <button type="button" className="btn primary" disabled={busy || pickItem === null} onClick={create}>Создать</button></div>
      </section>}

      {!room && !creating && <section className="panel">
        <b>Свободные комнаты</b>
        {lobby.filter((r) => r.canJoin).map((r) => <div className="room-row" key={r.id}>
          <div><b>{r.players[0]?.nickname}</b><small>{r.players.length}/{r.maxPlayers} · ставка {r.stake ? lave(r.stake) + ' LAVE' : 'без ставки'}{r.durationSec ? ` · ${r.durationSec} сек.` : ''}</small></div>
          <button type="button" className="btn primary" disabled={busy} onClick={() => join(r)}>Войти</button>
        </div>)}
        {lobby.filter((r) => r.canJoin).length === 0 && <p className="empty">Свободных комнат нет. Создай свою!</p>}
        {pickItem !== null || freeItems.length === 0 ? null : <p className="hint">Выбери вещь в комнате, чтобы войти в неё.</p>}
        {freeItems.length > 0 && lobby.some((r) => r.canJoin) && <ItemPicker items={freeItems} selected={pickItem} onPick={setPickItem} />}
      </section>}
    </div>
  );
}

function ItemPicker({ items, selected, onPick }: { items: { id: number; itemId: number }[]; selected: number | null; onPick: (id: number) => void }) {
  const { items: catalog } = useStore();
  if (!items.length) return <p className="empty">У тебя нет свободных вещей для ставки.</p>;
  return <div className="picker-grid" role="listbox" aria-label="Вещь для ставки">
    {items.map((o) => { const it = catalog.get(o.itemId)!; return <button type="button" key={o.id} role="option" aria-selected={selected === o.id}
      className={selected === o.id ? 'picker-item on' : 'picker-item'} onClick={() => onPick(o.id)}><ItemImage item={it} /><small>{it.name}</small></button>; })}
  </div>;
}
