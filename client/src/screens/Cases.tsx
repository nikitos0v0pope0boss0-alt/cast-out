import { useEffect, useMemo, useRef, useState } from 'react';
import type { CaseDef, ItemDef, OpenResult, PlayerState } from '../../../shared/domain.ts';
import { haptic, request, requestId, retrying } from '../api.ts';
import { CaseBox, Icon, ItemCard, ItemImage, ItemSheet, rarityVar } from '../components/ui.tsx';
import { lave, percent, rarityRank, rate } from '../format.ts';
import { useLiveBalance, useStore } from '../store.tsx';
import { CaseModel, caseTint } from '../three/CaseModel.tsx';

const WIN_INDEX = 42;

/** Анимация только показывает результат, который сервер уже принял и записал. */
function Opening({ box, result, onClose, onAgain, onAgainLabel }: { box: CaseDef; result: OpenResult; onClose: () => void; onAgain: (() => void) | null; onAgainLabel: string }) {
  const { items, catalog, act, busy, toast } = useStore();
  const won = items.get(result.itemId)!;
  const rarity = catalog.rarities[won.rarity];
  const [revealed, setRevealed] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const reel = useMemo(() => {
    // Декоративная лента: вещи берутся по настоящим шансам кейса, выигрыш стоит на позиции WIN_INDEX.
    const pick = () => { let r = Math.random(); for (const d of box.drops) { r -= d.chance; if (r <= 0) return items.get(d.itemId)!; } return items.get(box.drops[0]!.itemId)!; };
    return Array.from({ length: WIN_INDEX + 6 }, (_, i) => (i === WIN_INDEX ? won : pick())).filter(Boolean) as ItemDef[];
  }, []);

  useEffect(() => {
    const el = strip.current!;
    const cell = (el.children[0] as HTMLElement).offsetWidth + 8;
    const target = WIN_INDEX * cell + (cell - 8) / 2 + (Math.random() - 0.5) * cell * 0.6;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const anim = el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-target}px)` }],
      { duration: reduced ? 300 : 5200 + rarityRank(won.rarity) * 180, easing: 'cubic-bezier(.08,.72,.12,1)', fill: 'forwards' });
    let last = -1, frame = 0;
    const ticks = () => { const i = Math.floor(-new DOMMatrix(getComputedStyle(el).transform).m41 / cell); if (i !== last) { last = i; haptic('light'); } frame = requestAnimationFrame(ticks); };
    frame = requestAnimationFrame(ticks);
    anim.onfinish = () => { cancelAnimationFrame(frame); setTimeout(() => { setRevealed(true); haptic('success'); }, 250); };
    return () => { cancelAnimationFrame(frame); anim.onfinish = null; anim.cancel(); };
  }, []);

  const particles = [0, 0, 8, 14, 24, 36, 48][rarityRank(won.rarity)]!;
  return (
    <div className="opening" style={rarityVar(rarity.color)} role="dialog" aria-modal="true" aria-label="Открытие кейса">
      {!revealed ? <>
        <h2>{box.name}</h2>
        <CaseModel height={150} tint={caseTint(box.slug)} />
        <div className="reel"><div className="reel-marker" /><div className="reel-strip" ref={strip}>
          {reel.map((it, i) => <div key={i} className="reel-cell" style={rarityVar(catalog.rarities[it.rarity].color)}><ItemImage item={it} /></div>)}
        </div></div>
        <button type="button" className="btn ghost" onClick={() => setRevealed(true)}>Пропустить</button>
      </> : <div className={`reveal fx-${won.rarity}`} data-test="reveal">
        <div className="flash" /><div className="rays" />
        {Array.from({ length: particles }, (_, i) => <i key={i} className="spark" style={{ '--a': `${(360 / particles) * i}deg`, '--d': `${90 + (i % 5) * 28}px`, animationDelay: `${(i % 7) * 40}ms` } as React.CSSProperties} />)}
        <span className="badge">{rarity.label}</span>
        <div className="reveal-art"><ItemImage item={won} /></div>
        <small>{won.brand}</small>
        <h3>{won.name}</h3>
        <p>+{rate(won.income)} LAVE/сек · {lave(won.baseValue)} LAVE{result.isNew ? ' · Новинка в коллекции' : ' · Дубликат'}</p>
        <div className="actions column">
          <button type="button" className="btn primary" disabled={busy} onClick={async () => { if (await act('POST', '/api/equip', { category: won.category, userItemId: result.userItemId })) { toast('Надето'); onClose(); } }}>Надеть сейчас</button>
          {onAgain && <button type="button" className="btn" disabled={busy} onClick={onAgain}>{onAgainLabel}</button>}
          <button type="button" className="btn ghost" onClick={onClose}>В коллекцию</button>
        </div>
      </div>}
    </div>
  );
}

/** Категории в порядке первого появления, внутри категории — по номеру кейса (C01…C50). */
function sortCases<T extends { slug: string; theme: string }>(list: T[]): T[] {
  const order = [...new Set(list.map((c) => c.theme))];
  const num = (c: T) => Number(c.slug.replace(/\D/g, '')) || 999;
  return [...list].sort((a, b) => order.indexOf(a.theme) - order.indexOf(b.theme) || num(a) - num(b));
}

/** Три самые редкие вещи кейса для превью. */
function previewDrops<T extends { chance: number }>(drops: T[]): T[] {
  return [...drops].sort((a, b) => a.chance - b.chance).slice(0, 3);
}

export function Cases() {
  const { catalog, state, items, apply, toast, refresh, reloadCatalog } = useStore();
  const balance = useLiveBalance();
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const [opening, setOpening] = useState<{ box: CaseDef; result: OpenResult; state: PlayerState; key: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [bulkCount, setBulkCount] = useState(2);
  const [bulkResults, setBulkResults] = useState<{ box: CaseDef; results: OpenResult[] } | null>(null);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'default' | 'price-asc' | 'price-desc' | 'name'>('default');
  const [bulkAnim, setBulkAnim] = useState<{ count: number; name: string } | null>(null);
  const box = catalog.cases.find((c) => c.id === selected);
  const visibleCases = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = sortCases(catalog.cases).filter((c) => !q || c.name.toLowerCase().includes(q) || c.theme.toLowerCase().includes(q));
    if (sortBy === 'price-asc') return [...list].sort((a, b) => a.price - b.price);
    if (sortBy === 'price-desc') return [...list].sort((a, b) => b.price - a.price);
    if (sortBy === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    return list;
  }, [catalog.cases, query, sortBy]);
  useEffect(() => { void reloadCatalog(); }, []);

  const open = async (c: CaseDef, free: boolean) => {
    if (loading) return;
    setLoading(true); setOpening(null);
    const id = requestId();
    try {
      const r = await retrying(() => request<{ result: OpenResult; state: PlayerState }>('POST', `/api/cases/${c.id}/open`, { requestId: id, free, expectedPrice: c.price }));
      if (!items.has(r.result.itemId)) await reloadCatalog();
      setOpening({ box: c, result: r.result, state: r.state, key: id });
      // Состояние применяется под анимацией: баланс уже списан сервером.
      apply(r.state);
    } catch (e) { toast((e as Error).message, 'error'); await reloadCatalog(); await refresh(); }
    finally { setLoading(false); }
  };

  const overlay = opening && <Opening key={opening.key} box={opening.box} result={opening.result} onClose={() => setOpening(null)}
    onAgain={opening.result.free ? (state.profile.freeCases > 0 ? () => open(opening.box, true) : null) : (balance >= opening.box.price ? () => open(opening.box, false) : null)}
    onAgainLabel={opening.result.free ? 'Открыть ещё бесплатно' : `Открыть ещё · ${lave(opening.box.price)} LAVE`} />;

  const openBulk = async (c: CaseDef, count: number) => {
    if (loading || balance < c.price * count) return;
    setLoading(true); setOpening(null); setBulkResults(null);
    setBulkAnim({ count, name: c.name });
    const started = Date.now();
    try {
      const requestIds = Array.from({ length: count }, () => requestId());
      const r = await retrying(() => request<{ result: OpenResult[]; state: PlayerState }>('POST', `/api/cases/${c.id}/open-bulk`, { count, requestIds, expectedPrice: c.price }));
      // Анимация идёт не меньше 2.4 с, даже если сервер ответил быстро.
      await new Promise((res) => setTimeout(res, Math.max(0, 2400 - (Date.now() - started))));
      apply(r.state); setBulkResults({ box: c, results: r.result }); haptic('success');
    } catch (e) { toast((e as Error).message, 'error'); await refresh(); }
    finally { setLoading(false); setBulkAnim(null); }
  };


  if (!box) return (
    <div className="page">
      <h1>Кейсы</h1>
      <p className="lead">Шансы каждой вещи видны до открытия. Результат определяет сервер.</p>
      <div className="case-filters">
        <input type="search" placeholder="Поиск по названию или теме" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Поиск кейсов" />
        <select aria-label="Сортировка" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
          <option value="default">По категориям</option>
          <option value="price-asc">Дешевле</option>
          <option value="price-desc">Дороже</option>
          <option value="name">По названию</option>
        </select>
      </div>
      {visibleCases.length === 0 && <p className="empty">Ничего не нашли.</p>}
      <div className="ios-list">
        {visibleCases.map((c) => <button type="button" key={c.id} className="ios-row case-row" onClick={() => setSelected(c.id)} data-case={c.slug}>
          <span className="case-thumb"><CaseBox c={c} /></span>
          <span className="ios-text"><b>{c.name}</b><small>{c.theme} · {c.drops.length} вещей</small>
            <span className="case-preview">{previewDrops(c.drops).map((d) => { const it = items.get(d.itemId); return it ? <span key={d.itemId} className="case-mini"><ItemImage item={it} /></span> : null; })}</span>
          </span>
          {state.profile.freeCases > 0 && c.slug === catalog.freeCaseSlug && <span className="badge solid free">Бесплатно</span>}
          <span className="price">{lave(c.price)}</span>
          <span className="ios-chev">›</span>
        </button>)}
      </div>
      {overlay}
    </div>
  );

  const free = state.profile.freeCases > 0 && box.slug === catalog.freeCaseSlug;
  const drops = box.drops.map((d) => ({ ...d, item: items.get(d.itemId)! })).filter((d) => d.item)
    .sort((a, b) => rarityRank(b.item.rarity) - rarityRank(a.item.rarity));
  return (
    <div className="page has-footer">
      <button type="button" className="back" onClick={() => setSelected(null)}>← Все кейсы</button>
      <div className="case-hero"><CaseModel height={200} tint={caseTint(box.slug)} /><h1>{box.name}</h1><p className="lead">{box.theme}. {box.description}</p></div>
      <h2>Шансы по редкости</h2>
      <div className="odds">{Object.entries(box.rarityChances).reverse().map(([r, chance]) => {
        const s = catalog.rarities[r as keyof typeof catalog.rarities];
        return <div key={r} style={rarityVar(s.color)}><span>{s.label}</span><i><em style={{ width: `${Math.max(1.5, chance! * 100)}%` }} /></i><b>{percent(chance!)}</b></div>;
      })}</div>
      <h2>Содержимое · {drops.length}</h2>
      <div className="grid">{drops.map((d) => <ItemCard key={d.itemId} item={d.item} note={percent(d.chance)} onClick={() => setDetail(d.itemId)} />)}</div>
      <footer className="sticky">
        <button type="button" className="btn primary wide" data-test="open-case" disabled={loading || !drops.length || (!free && balance < box.price)} onClick={() => open(box, free)}>
          {loading ? 'Открываем…' : free ? <><Icon name="gift" size={18} /> Открыть бесплатно</> : balance < box.price ? `Не хватает ${lave(box.price - balance + 999)} LAVE` : `Открыть · ${lave(box.price)} LAVE`}
        </button>
        {!free && <div className="bulk-open"><span>Открыть сразу</span><select aria-label="Количество кейсов" value={bulkCount} onChange={(e) => setBulkCount(Number(e.target.value))}>{[2,3,4,5,6].map(n=><option key={n} value={n}>{n} шт.</option>)}</select><button type="button" className="btn" disabled={loading || balance < box.price * bulkCount} onClick={() => void openBulk(box, bulkCount)}>{loading ? '…' : `Открыть · ${lave(box.price * bulkCount)} LAVE`}</button></div>}
      </footer>
      {detail !== null && <ItemSheet itemId={detail} onClose={() => setDetail(null)} />}
      {bulkResults && <div className="sheet-backdrop" role="dialog" aria-modal="true"><section className="sheet bulk-results"><button className="sheet-close" onClick={() => setBulkResults(null)}>✕</button><h2>Результаты · {bulkResults.results.length} кейса</h2><div className="grid">{bulkResults.results.map((r,i)=>{const it=items.get(r.itemId);return it?<ItemCard key={r.userItemId} item={it} note={r.isNew?'НОВИНКА':'ДУБЛИКАТ'} onClick={()=>setDetail(it.id)}/>:null;})}</div><button className="btn primary wide" onClick={()=>setBulkResults(null)}>Забрать в коллекцию</button></section></div>}
      {bulkAnim && <div className="bulk-anim" role="status" aria-live="polite"><h2>{bulkAnim.name}</h2><div className="bulk-reels">{Array.from({ length: bulkAnim.count }, (_, i) => <div key={i} className="bulk-reel" style={{ animationDelay: `${i * 120}ms` }}><span /></div>)}</div><p>Открываем {bulkAnim.count} шт.…</p></div>}
      {overlay}
    </div>
  );
}
