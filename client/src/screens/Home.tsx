import { useEffect, useState } from 'react';
import { CATEGORIES, CATEGORY_LABELS, DEFAULT_CHARACTER, type Category } from '../../../shared/domain.ts';
import { haptic, request } from '../api.ts';
import { Icon, Sheet, SlotPicker } from '../components/ui.tsx';
import { date, duration, lave, rate } from '../format.ts';
import { useStore, useTick } from '../store.tsx';
import { CharacterView } from '../three/CharacterView.tsx';

interface GameEvent { id: number; title: string; description: string; type: string; multiplier: number; reward: number; endsAt: string; claimed: boolean }

function Bonus() {
  const { state, receivedAt, act, busy, toast } = useStore();
  useTick(1000);
  const left = Date.parse(state.bonus.availableAt) - Date.parse(state.serverTime) - (performance.now() - receivedAt);
  const ready = left <= 0;
  return (
    <button type="button" className={ready ? 'bonus ready' : 'bonus'} disabled={!ready || busy} data-test="bonus"
      onClick={async () => { if (await act('POST', '/api/bonus/claim')) { haptic('success'); toast(`+${lave(state.bonus.amount)} LAVE`); } }}>
      <Icon name="gift" />
      <span><b>{ready ? 'Забрать награду' : duration(left)}</b><small>+{lave(state.bonus.amount)} LAVE каждые {Math.round(state.bonus.intervalSec / 360) / 10} ч</small></span>
    </button>
  );
}

function Events() {
  const { act, busy, toast } = useStore();
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [open, setOpen] = useState(false);
  const load = () => request<GameEvent[]>('GET', '/api/events').then(setEvents).catch(() => {});
  useEffect(() => { void load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, []);
  if (!events.length) return null;
  const fresh = events.filter((e) => e.type !== 'gift' || !e.claimed).length;
  return (
    <>
      <button type="button" className="event-pill" onClick={() => setOpen(true)}>✦ События{fresh ? ` · ${fresh}` : ''}</button>
      {open && <Sheet title="События" onClose={() => setOpen(false)}>
        {events.map((e) => <article key={e.id} className="row-card">
          <div><b>{e.title}</b><p>{e.description}</p><small>До {date(e.endsAt)}</small></div>
          {e.type === 'gift'
            ? <button type="button" className="btn small primary" disabled={busy || e.claimed} onClick={async () => { if (await act('POST', `/api/events/${e.id}/claim`)) { toast(`+${lave(e.reward)} LAVE`); void load(); } }}>{e.claimed ? 'Получено' : `+${lave(e.reward)}`}</button>
            : <span className="badge solid">Доход ×{e.multiplier}</span>}
        </article>)}
      </Sheet>}
    </>
  );
}

interface Post { id: number; title: string; body: string; imageUrl: string | null; createdAt: string }

/** Лента новостей: посты, которые публикует админ. */
function Feed() {
  const [posts, setPosts] = useState<Post[]>([]);
  useEffect(() => { request<Post[]>('GET', '/api/posts').then(setPosts).catch(() => {}); }, []);
  return (
    <section className="feed" aria-label="Новости">
      <h2>Новости</h2>
      {posts.length === 0 && <p className="feed-empty">Пока тут пусто. Новости появятся здесь.</p>}
      {posts.map((p) => <article key={p.id} className="post-card">
        {p.imageUrl && <img src={p.imageUrl} alt="" loading="lazy" />}
        <b>{p.title}</b>
        {p.body && <p>{p.body}</p>}
        <small>{date(p.createdAt)}</small>
      </article>)}
    </section>
  );
}

export function Home() {
  const { state, worn, act, busy, go, catalog } = useStore();
  const [slot, setSlot] = useState<Category | null>(null);
  const active = state.outfits.find((o) => o.id === state.activeOutfitId);
  const freeCase = catalog.cases.find((c) => c.slug === catalog.freeCaseSlug);
  const p = state.profile;
  return (
    <div className="home">
      <div className="home-top">
        <button type="button" className="big-tile" data-go="collection" onClick={() => go('collection')}><Icon name="collection" size={28} /><b>Коллекция</b><small>{state.inventory.length} вещей</small></button>
        <button type="button" className="big-tile" data-go="outfits" onClick={() => go('outfits')}><Icon name="outfits" size={28} /><b>Аутфиты</b><small>{state.outfits.length} образов</small></button>
      </div>
      <CharacterView character={state.character ?? DEFAULT_CHARACTER} worn={worn(active?.slots)} />
      <div className="home-info">
        <div className="income"><small>Доход образа</small><strong data-test="income">+{rate(p.effectiveRate)}</strong><span>LAVE / сек{p.multiplier > 1 ? ` · ×${p.multiplier}` : ''}</span></div>
        <button type="button" className="outfit-pill" onClick={() => go('outfits')}>{active?.name ?? 'Образ'} →</button>
        <Events />
      </div>
      <nav className="rail" aria-label="Категории одежды">
        {CATEGORIES.map((c) => <button type="button" key={c} aria-label={CATEGORY_LABELS[c]} title={CATEGORY_LABELS[c]} data-slot={c}
          className={active?.slots[c] ? 'rail-btn on' : 'rail-btn'} onClick={() => setSlot(c)}><Icon name={c} /></button>)}
      </nav>
      <Feed />
      <div className="home-bottom">
        {p.freeCases > 0 && freeCase && <button type="button" className="free-banner" onClick={() => go('cases')}><b>Бесплатный кейс ждёт</b><span>{freeCase.name} →</span></button>}
        <Bonus />
      </div>
      {slot && <SlotPicker category={slot} current={active?.slots[slot]} onClose={() => setSlot(null)}
        onPick={async (id) => { if (!busy && await act('POST', '/api/equip', { category: slot, userItemId: id })) { haptic('light'); setSlot(null); } }} />}
    </div>
  );
}
