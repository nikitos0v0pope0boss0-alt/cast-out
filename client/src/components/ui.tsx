import { useEffect, useMemo, type CSSProperties, type ReactNode } from 'react';
import { CATEGORY_LABELS, type CaseDef, type Category, type ItemDef, type OwnedItem, type Rarity } from '../../../shared/domain.ts';
import { lave, rate } from '../format.ts';
import { useStore } from '../store.tsx';
import { itemImage } from '../three/thumbs.ts';
import { ItemViewer } from '../three/ItemModel.tsx';

const PATHS: Record<string, string> = {
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', cases: 'M3 8 12 4l9 4v9l-9 4-9-4zM3 8l9 4 9-4M12 12v9',
  collection: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', outfits: 'M12 7a2 2 0 1 1 2-2M12 7v2L3 16v2h18v-2l-9-7',
  upgrader: 'M12 20V5M6 11l6-6 6 6M5 20h14', games: 'M6 8h12a4 4 0 0 1 4 4v4a2 2 0 0 1-3.4 1.4L16 15H8l-2.6 2.4A2 2 0 0 1 2 16v-4a4 4 0 0 1 4-4zM8 10v4M6 12h4M16 11h.01M18 13h.01', account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4.5 4-6 8-6s7 1.500 8 6',
  head: 'M4 15c0-6 3.500-9 8-9s8 3 8 9zM4 15h19', face: 'M3 12a4 3.500 0 1 0 8 0 4 3.500 0 1 0-8 0M13 12a4 3.500 0 1 0 8 0 4 3.500 0 1 0-8 0M11 11h2',
  outer: 'M8 4 3 7v13h5V11M16 4l5 3v13h-5V11M8 4l4 5 4-5M8 11v9h8v-9M12 9v11', top: 'M8 4 3 7l2 5 3-1v9h8v-9l3 1 2-5-5-3c-1 3-7 3-8 0z',
  legs: 'M7 3h10l2 18h-5l-2-12-2 12H5z', shoes: 'M3 9v8h18v-2c0-3-6-2-9-6l-2 2-3-3zM3 14h18',
  jewelry: 'M7 4c-5 7-2 12 5 12s10-5 5-12M12 16l-2.500 3 2.500 2 2.500-2z', underwear: 'M4 7h16v4l-6 7h-4l-6-7zM4 10h16',
  belt: 'M2 10h20v5H2zM9 8h7v9H9zM12 12.500h4', accessory: 'M5 9h14l1 11H4zM8 9V7a4 4 0 0 1 8 0v2',
  close: 'M6 6l12 12M18 6 6 18', plus: 'M12 5v14M5 12h14', check: 'M4 12l5 5L20 6', lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5', gift: 'M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7C8 7 7 3 9.500 3S12 7 12 7s0-4 2.500-4S16 7 12 7',
};

export const Icon = ({ name, size = 22 }: { name: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.600" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

export const Logo = () => <div className="logo">CAST<span>OUTFIT</span></div>;

export function useRarity(r: Rarity) { return useStore().catalog.rarities[r]; }
export const rarityVar = (color: string) => ({ '--r': color }) as CSSProperties;

export function ItemImage({ item }: { item: ItemDef }) {
  const src = useMemo(() => item.imageUrl ?? itemImage(item.category, item.art), [item]);
  return src ? <img className="item-img" src={src} alt={item.name} draggable={false} /> : <span className="item-img fallback"><Icon name={item.category} size={40} /></span>;
}

export function ItemCard({ item, count, selected, equipped, bound, note, onClick }: {
  item: ItemDef; count?: number; selected?: boolean; equipped?: boolean; bound?: boolean; note?: string; onClick?: () => void;
}) {
  const r = useRarity(item.rarity);
  return (
    <button type="button" className={`card r-${item.rarity}${selected ? ' selected' : ''}`} style={rarityVar(r.color)} onClick={onClick} data-item={item.slug} data-rarity={item.rarity}>
      <span className="card-art"><ItemImage item={item} /></span>
      {count !== undefined && count > 1 && <span className="card-count">×{count}</span>}
      {equipped && <span className="card-flag"><Icon name="check" size={12} /></span>}
      {bound && <span className="card-flag lock"><Icon name="lock" size={12} /></span>}
      <span className="card-brand">{item.brand}</span>
      <span className="card-name">{item.name}</span>
      <span className="card-meta"><i>{r.label}</i><b>{note ?? `+${rate(item.income)}/с`}</b></span>
    </button>
  );
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header><h2>{title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Закрыть"><Icon name="close" /></button></header>
        <div className="sheet-body">{children}</div>
      </section>
    </div>
  );
}

export const Chips = <T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) => (
  <div className="chips">{options.map(([v, label]) => <button type="button" key={v} className={v === value ? 'chip active' : 'chip'} onClick={() => onChange(v)}>{label}</button>)}</div>
);

export const CaseBox = ({ c, size = 'md' }: { c: CaseDef; size?: 'md' | 'lg' }) => (
  <span className={`casebox ${size} cb-${c.slug}`} style={{ '--from': c.design.from, '--to': c.design.to, '--ink': c.design.ink } as CSSProperties}>
    <span className="casebox-lid" />
    <span className="casebox-body"><small>{c.design.tag}</small><strong>{c.name}</strong><em>CAST ✦ OUTFIT</em></span>
  </span>
);

/** Подробности предмета и действия с конкретным экземпляром. */
export function ItemSheet({ itemId, onClose }: { itemId: number; onClose: () => void }) {
  const { items, state, catalog, act, busy, toast, startUpgrade } = useStore();
  const item = items.get(itemId);
  if (!item) return null;
  const rarity = catalog.rarities[item.rarity];
  const copies = state.inventory.filter((i) => i.itemId === itemId);
  const active = state.outfits.find((o) => o.id === state.activeOutfitId);
  const wornId = active?.slots[item.category];
  const wornCopy: OwnedItem | undefined = copies.find((c) => c.id === wornId);
  const used = new Set(state.outfits.flatMap((o) => Object.values(o.slots)));
  const spare = [...copies].reverse().find((c) => !used.has(c.id)) ?? copies[0];
  const sources = [...new Set(copies.map((c) => c.sourceLabel))];
  const cases = catalog.cases.filter((c) => c.drops.some((d) => d.itemId === itemId));
  const sellPrice = Math.floor(item.baseValue * catalog.sellRate);

  const sell = async () => {
    if (!spare || !window.confirm(`Продать «${item.name}» за ${lave(sellPrice)} LAVE?${used.has(spare.id) ? ' Вещь будет снята с образов.' : ''}`)) return;
    if (await act('POST', `/api/items/${spare.id}/sell`)) { toast(`Продано: +${lave(sellPrice)} LAVE`); if (copies.length === 1) onClose(); }
  };

  return (
    <Sheet title={item.brand} onClose={onClose}>
      <div className={`detail-art r-${item.rarity}`} style={rarityVar(rarity.color)}><ItemViewer item={item} /><span className="badge">{rarity.label}</span></div>
      {item.assetStatus === 'pending' && <p className="asset-note">Фото ожидается: показан приближённый вид по описанию вещи.</p>}
      <h3 className="detail-name">{item.name}</h3>
      <dl className="specs">
        <div><dt>Категория</dt><dd>{CATEGORY_LABELS[item.category]}</dd></div>
        <div><dt>Доход в образе</dt><dd>+{rate(item.income)} LAVE/сек</dd></div>
        <div><dt>Базовая стоимость</dt><dd>{lave(item.baseValue)} LAVE</dd></div>
        <div><dt>В инвентаре</dt><dd>{copies.length} шт.{copies.length > 1 ? ` (дубликатов: ${copies.length - 1})` : ''}</dd></div>
        <div><dt>Источник получения</dt><dd>{sources.join(', ') || cases.map((c) => `Кейс «${c.name}»`).join(', ') || 'Апгрейдер, награды'}</dd></div>
      </dl>
      {copies.length > 0 && <div className="actions">
        {wornCopy
          ? <button type="button" className="btn" disabled={busy} onClick={() => act('POST', '/api/equip', { category: item.category, userItemId: null })}>Снять</button>
          : <button type="button" className="btn primary" disabled={busy} onClick={async () => { if (await act('POST', '/api/equip', { category: item.category, userItemId: spare!.id })) toast('Надето'); }}>Надеть</button>}
        <button type="button" className="btn" disabled={busy || !spare || spare.bound} onClick={() => { startUpgrade(spare!.id); onClose(); }}>Апгрейд</button>
        <button type="button" className="btn ghost" disabled={busy || !spare || spare.bound} onClick={sell}>Продать · {lave(sellPrice)}</button>
      </div>}
      {spare?.bound && <p className="hint">Вещь куплена за Stars и привязана к аккаунту: её нельзя продать или поставить в апгрейд.</p>}
    </Sheet>
  );
}

/** Выбор вещи для слота образа. */
export function SlotPicker({ category, current, onPick, onClose }: { category: Category; current: number | undefined; onPick: (id: number | null) => void; onClose: () => void }) {
  const { state, items, go, busy } = useStore();
  const list = state.inventory.map((o) => ({ o, def: items.get(o.itemId)! })).filter((x) => x.def?.category === category)
    .sort((a, b) => b.def.income - a.def.income);
  const info = current === undefined ? null : items.get(state.inventory.find((i) => i.id === current)?.itemId ?? -1);
  return (
    <Sheet title={CATEGORY_LABELS[category]} onClose={onClose}>
      {info && <div className="worn-row"><span>Сейчас: <b>{info.name}</b> · +{rate(info.income)}/с</span><button type="button" className="btn small" disabled={busy} onClick={() => onPick(null)}>Снять</button></div>}
      {list.length === 0
        ? <div className="empty"><p>В этой категории пока пусто.</p><button type="button" className="btn primary" onClick={() => { onClose(); go('cases'); }}>Открыть кейсы</button></div>
        : <div className="grid">{list.map(({ o, def }) => <ItemCard key={o.id} item={def} bound={o.bound} selected={o.id === current} equipped={o.id === current} onClick={() => onPick(o.id === current ? null : o.id)} />)}</div>}
    </Sheet>
  );
}
