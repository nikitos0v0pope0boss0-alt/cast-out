import { useEffect, useMemo, useState } from 'react';
import { RARITIES, type ItemDef, type Rarity } from '../../shared/domain.ts';
import { api, lave, toMilli } from './api.ts';
import { Field, Modal, Table, useRun } from './ui.tsx';

interface CaseRow {
  id: number; slug: string; name: string; theme: string; description: string; price: number; enabled: boolean; sort: number;
  design: { from: string; to: string; ink: string; tag: string };
  rarityWeights: Partial<Record<Rarity, number>>; items: { itemId: number; weight: number }[];
}

function Editor({ row, items, onClose, onSaved }: { row: CaseRow | null; items: ItemDef[]; onClose: () => void; onSaved: () => void }) {
  const run = useRun();
  const [c, setC] = useState({
    slug: row?.slug ?? '', name: row?.name ?? '', theme: row?.theme ?? '', description: row?.description ?? '', price: String((row?.price ?? 1000000) / 1000),
    sort: String(row?.sort ?? 10), enabled: row?.enabled ?? true, design: row?.design ?? { from: '#c9d0da', to: '#4d5666', ink: '#0d0f14', tag: 'NEW' },
  });
  const [weights, setWeights] = useState<Record<string, string>>(Object.fromEntries(RARITIES.map((r) => [r, String(row?.rarityWeights[r] ?? 0)])));
  const [picked, setPicked] = useState<Map<number, string>>(new Map((row?.items ?? []).map((i) => [i.itemId, String(i.weight)])));
  const [filter, setFilter] = useState('');
  const available = items.filter((i) => (i as { enabled?: boolean }).enabled !== false);
  const shown = available.filter((i) => `${i.name} ${i.brand}`.toLowerCase().includes(filter.toLowerCase()));

  // Предпросмотр итоговых шансов — та же логика, что на сервере (редкость → предмет внутри неё).
  const odds = useMemo(() => {
    const byRarity = new Map<Rarity, number>();
    for (const [id, w] of picked) { const it = items.find((i) => i.id === id); if (it) byRarity.set(it.rarity, (byRarity.get(it.rarity) ?? 0) + Number(w || 0)); }
    const active = RARITIES.filter((r) => Number(weights[r]) > 0 && (byRarity.get(r) ?? 0) > 0);
    const total = active.reduce((s, r) => s + Number(weights[r]), 0);
    return Object.fromEntries(active.map((r) => [r, Number(weights[r]) / total])) as Partial<Record<Rarity, number>>;
  }, [picked, weights, items]);

  const toggle = (id: number) => setPicked((m) => { const n = new Map(m); n.has(id) ? n.delete(id) : n.set(id, '100'); return n; });
  const save = async () => {
    const body = {
      slug: c.slug, name: c.name, theme: c.theme, description: c.description, price: toMilli(c.price), design: c.design, enabled: c.enabled, sort: Number(c.sort) || 0,
      rarityWeights: Object.fromEntries(RARITIES.map((r) => [r, Math.max(0, Math.round(Number(weights[r]) || 0))])),
      items: [...picked].map(([itemId, w]) => ({ itemId, weight: Math.max(1, Math.round(Number(w) || 1)) })),
    };
    if (await run(() => (row ? api('PUT', `/cases/${row.id}`, body) : api('POST', '/cases', body)))) { onSaved(); onClose(); }
  };
  return (
    <Modal title={row ? `Кейс «${row.name}»` : 'Новый кейс'} onClose={onClose}>
      <div className="form">
        <Field label="Название"><input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
        <Field label="Slug"><input value={c.slug} onChange={(e) => setC({ ...c, slug: e.target.value })} /></Field>
        <Field label="Цена, LAVE"><input inputMode="decimal" value={c.price} onChange={(e) => setC({ ...c, price: e.target.value })} /></Field>
        <Field label="Порядок"><input inputMode="numeric" value={c.sort} onChange={(e) => setC({ ...c, sort: e.target.value })} /></Field>
        <Field label="Тематика" wide><input value={c.theme} onChange={(e) => setC({ ...c, theme: e.target.value })} /></Field>
        <Field label="Описание" wide><input value={c.description} onChange={(e) => setC({ ...c, description: e.target.value })} /></Field>
        <Field label="Цвет 1"><input type="color" value={c.design.from} onChange={(e) => setC({ ...c, design: { ...c.design, from: e.target.value } })} /></Field>
        <Field label="Цвет 2"><input type="color" value={c.design.to} onChange={(e) => setC({ ...c, design: { ...c.design, to: e.target.value } })} /></Field>
        <Field label="Цвет текста"><input type="color" value={c.design.ink} onChange={(e) => setC({ ...c, design: { ...c.design, ink: e.target.value } })} /></Field>
        <Field label="Надпись на коробке"><input maxLength={16} value={c.design.tag} onChange={(e) => setC({ ...c, design: { ...c.design, tag: e.target.value } })} /></Field>
        <label className="check"><input type="checkbox" checked={c.enabled} onChange={(e) => setC({ ...c, enabled: e.target.checked })} /> Показывать игрокам</label>
      </div>
      <h3>Веса редкостей</h3>
      <p className="muted">Целые числа. Шанс редкости = её вес / сумма весов редкостей, в которых есть предметы.</p>
      <div className="weights">{RARITIES.map((r) => <label key={r}><span><i className="dot" style={{ background: `var(--${r})` }} />{r}</span>
        <input inputMode="numeric" value={weights[r]} onChange={(e) => setWeights({ ...weights, [r]: e.target.value })} />
        <b>{odds[r] === undefined ? '—' : `${(odds[r]! * 100).toLocaleString('ru-RU', { maximumFractionDigits: 3 })}%`}</b></label>)}</div>
      <h3>Предметы в кейсе · {picked.size}</h3>
      <p className="muted">Вес предмета делит шанс редкости между вещами этой редкости. У предметов «только магазин» выпадение отключено сервером.</p>
      <input className="search" placeholder="Поиск предмета" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="picker">{shown.map((i) => <div key={i.id} className={picked.has(i.id) ? 'pick on' : 'pick'}>
        <label><input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} /> <i className="dot" style={{ background: `var(--${i.rarity})` }} />{i.name} <small className="muted">{i.brand}</small></label>
        {picked.has(i.id) && <input aria-label={`Вес ${i.name}`} inputMode="numeric" value={picked.get(i.id)} onChange={(e) => setPicked(new Map(picked).set(i.id, e.target.value))} />}
      </div>)}</div>
      <footer><button type="button" className="primary" onClick={save}>Сохранить кейс</button></footer>
    </Modal>
  );
}

export function Cases() {
  const [rows, setRows] = useState<CaseRow[]>([]);
  const [items, setItems] = useState<(ItemDef & { enabled: boolean })[]>([]);
  const [edit, setEdit] = useState<CaseRow | 'new' | null>(null);
  const load = () => Promise.all([api<CaseRow[]>('GET', '/cases').then(setRows), api<(ItemDef & { enabled: boolean })[]>('GET', '/items').then(setItems)]);
  useEffect(() => { void load(); }, []);
  return <>
    <div className="toolbar"><span /><button type="button" className="primary" onClick={() => setEdit('new')}>+ Кейс</button></div>
    <Table head={['Название', 'Тематика', 'Цена, LAVE', 'Предметов', 'Статус', '']}>
      {rows.map((c) => <tr key={c.id}>
        <td><b>{c.name}</b><small className="muted"> {c.slug}</small></td><td>{c.theme}</td><td>{lave(c.price)}</td><td>{c.items.length}</td>
        <td>{c.enabled ? <span className="tag on">виден</span> : <span className="tag off">скрыт</span>}</td>
        <td className="right"><button type="button" onClick={() => setEdit(c)}>Изменить</button></td></tr>)}
    </Table>
    {edit && <Editor row={edit === 'new' ? null : edit} items={items} onClose={() => setEdit(null)} onSaved={load} />}
  </>;
}
