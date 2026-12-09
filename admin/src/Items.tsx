import { useEffect, useRef, useState } from 'react';
import { ART_MODELS, CATEGORIES, CATEGORY_LABELS, PATTERNS, RARITIES, type Category, type ItemDef, type Pattern, type Rarity } from '../../shared/domain.ts';
import { api, lave, toMilli } from './api.ts';
import { Field, Modal, RarityDot, Table, useRun } from './ui.tsx';

type Row = ItemDef & { enabled: boolean; shopOnly: boolean };
interface Form {
  slug: string; name: string; brand: string; category: Category; rarity: Rarity; baseValue: string; income: string;
  model: string; color: string; accent: string; pattern: Pattern; enabled: boolean; shopOnly: boolean;
}

const blank: Form = { slug: '', name: '', brand: '', category: 'top', rarity: 'common', baseValue: '300', income: '0.1', model: 'tee', color: '#222222', accent: '#d8ff3e', pattern: 'solid', enabled: true, shopOnly: false };
const fromRow = (r: Row): Form => ({ slug: r.slug, name: r.name, brand: r.brand, category: r.category, rarity: r.rarity, baseValue: String(r.baseValue / 1000), income: String(r.income / 1000), model: r.art.model, color: r.art.color, accent: r.art.accent, pattern: r.art.pattern, enabled: r.enabled, shopOnly: r.shopOnly });

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error('Не удалось прочитать файл')); r.readAsDataURL(file); });
}

function Editor({ row, onClose, onSaved }: { row: Row | null; onClose: () => void; onSaved: () => void }) {
  const run = useRun();
  const [f, setF] = useState<Form>(row ? fromRow(row) : blank);
  const file = useRef<HTMLInputElement>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const body = { slug: f.slug, name: f.name, brand: f.brand, category: f.category, rarity: f.rarity, baseValue: toMilli(f.baseValue), income: toMilli(f.income),
      art: { model: f.model, color: f.color, accent: f.accent, pattern: f.pattern }, enabled: f.enabled, shopOnly: f.shopOnly };
    if (await run(() => (row ? api('PUT', `/items/${row.id}`, body) : api('POST', '/items', body)))) { onSaved(); onClose(); }
  };
  const upload = async (files: FileList | null) => {
    if (!files?.[0] || !row) return;
    const dataBase64 = await readFile(files[0]).catch(() => null);
    if (dataBase64 && await run(() => api('POST', `/items/${row.id}/image`, { dataBase64 }), 'Изображение загружено')) onSaved();
  };
  return (
    <Modal title={row ? `Предмет #${row.id}` : 'Новый предмет'} onClose={onClose}>
      <div className="form">
        <Field label="Название"><input value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Бренд"><input value={f.brand} onChange={(e) => set('brand', e.target.value)} /></Field>
        <Field label="Slug (a-z, 0-9, -)"><input value={f.slug} onChange={(e) => set('slug', e.target.value)} /></Field>
        <Field label="Категория"><select value={f.category} onChange={(e) => { const c = e.target.value as Category; setF((x) => ({ ...x, category: c, model: ART_MODELS[c][0]! })); }}>
          {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}</select></Field>
        <Field label="Редкость"><select value={f.rarity} onChange={(e) => set('rarity', e.target.value as Rarity)}>{RARITIES.map((r) => <option key={r}>{r}</option>)}</select></Field>
        <Field label="Стоимость, LAVE"><input inputMode="decimal" value={f.baseValue} onChange={(e) => set('baseValue', e.target.value)} /></Field>
        <Field label="Доходность, LAVE/сек"><input inputMode="decimal" value={f.income} onChange={(e) => set('income', e.target.value)} /></Field>
        <Field label="3D-модель"><select value={f.model} onChange={(e) => set('model', e.target.value)}>{ART_MODELS[f.category].map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Паттерн"><select value={f.pattern} onChange={(e) => set('pattern', e.target.value as Pattern)}>{PATTERNS.map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Основной цвет"><input type="color" value={f.color} onChange={(e) => set('color', e.target.value)} /></Field>
        <Field label="Акцентный цвет"><input type="color" value={f.accent} onChange={(e) => set('accent', e.target.value)} /></Field>
        <label className="check"><input type="checkbox" checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} /> Включён</label>
        <label className="check"><input type="checkbox" checked={f.shopOnly} onChange={(e) => set('shopOnly', e.target.checked)} /> Только магазин (не выпадает, нет в апгрейдере)</label>
      </div>
      {row && <div className="row-actions">
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
        <button type="button" onClick={() => file.current?.click()}>Загрузить изображение</button>
        {row.imageUrl && <><img className="thumb" src={row.imageUrl} alt="" /><button type="button" onClick={async () => { if (await run(() => api('POST', `/items/${row.id}/image`, { dataBase64: null }), 'Изображение убрано')) onSaved(); }}>Вернуть 3D-вид</button></>}
        <small className="muted">PNG, JPEG или WebP до 1.5 МБ. Без картинки игра рисует предмет сама.</small>
      </div>}
      <footer><button type="button" className="primary" onClick={save}>Сохранить</button></footer>
    </Modal>
  );
}

export function Items() {
  const run = useRun();
  const [rows, setRows] = useState<Row[]>([]);
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  const [q, setQ] = useState('');
  const load = () => api<Row[]>('GET', '/items').then(setRows);
  useEffect(() => { void load(); }, []);
  const list = rows.filter((r) => `${r.name} ${r.brand} ${r.slug}`.toLowerCase().includes(q.toLowerCase()));
  const remove = async (r: Row) => {
    if (!window.confirm(`Удалить «${r.name}»? Если предмет уже есть у игроков или в истории, он будет выключен, а не стёрт.`)) return;
    let result: { deleted: boolean } | undefined;
    if (await run(async () => { result = await api('DELETE', `/items/${r.id}`); }, 'Готово')) { void load(); if (result && !result.deleted) window.alert('Предмет выключен: у игроков остались его копии.'); }
  };
  return <>
    <div className="toolbar"><input placeholder="Поиск" value={q} onChange={(e) => setQ(e.target.value)} /><button type="button" className="primary" onClick={() => setEdit('new')}>+ Предмет</button></div>
    <Table head={['', 'Название', 'Бренд', 'Категория', 'Редкость', 'Стоимость', 'Доход/с', 'Статус', '']}>
      {list.map((r) => <tr key={r.id}>
        <td>{r.imageUrl ? <img className="thumb" src={r.imageUrl} alt="" /> : <i className="swatch" style={{ background: r.art.color }} />}</td>
        <td><b>{r.name}</b><small className="muted"> #{r.id}</small></td><td>{r.brand}</td><td>{CATEGORY_LABELS[r.category]}</td>
        <td><RarityDot color={`var(--${r.rarity})`} />{r.rarity}</td><td>{lave(r.baseValue)}</td><td>{lave(r.income)}</td>
        <td>{!r.enabled ? <span className="tag off">выключен</span> : r.shopOnly ? <span className="tag">магазин</span> : <span className="tag on">активен</span>}</td>
        <td className="right"><button type="button" onClick={() => setEdit(r)}>Изменить</button> <button type="button" className="danger" onClick={() => remove(r)}>Удалить</button></td>
      </tr>)}
    </Table>
    {edit && <Editor row={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={load} />}
  </>;
}
