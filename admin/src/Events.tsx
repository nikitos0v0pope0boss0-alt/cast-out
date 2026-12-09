import { useEffect, useState } from 'react';
import { api, lave, toMilli, when } from './api.ts';
import { Field, Table, useRun } from './ui.tsx';

interface Ev { id: number; title: string; description: string; type: 'income_multiplier' | 'gift'; multiplier_pct: number; reward: number; starts_at: string; ends_at: string }
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function Events() {
  const run = useRun();
  const [rows, setRows] = useState<Ev[]>([]);
  const [f, setF] = useState({ title: '', description: '', type: 'income_multiplier', multiplier: '2', reward: '100', startsAt: local(new Date()), endsAt: local(new Date(Date.now() + 86400000)) });
  const load = () => api<Ev[]>('GET', '/events').then(setRows);
  useEffect(() => { void load(); }, []);
  const create = async () => {
    const body = { title: f.title, description: f.description, type: f.type, multiplier: f.type === 'income_multiplier' ? Number(f.multiplier) : 1, reward: f.type === 'gift' ? toMilli(f.reward) : 0, startsAt: new Date(f.startsAt).toISOString(), endsAt: new Date(f.endsAt).toISOString() };
    if (await run(() => api('POST', '/events', body), 'Событие создано')) { setF({ ...f, title: '', description: '' }); void load(); }
  };
  const now = Date.now();
  return <>
    <h3>Новое событие</h3>
    <div className="form">
      <Field label="Название"><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      <Field label="Тип"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="income_multiplier">Множитель дохода</option><option value="gift">Подарок (разово каждому)</option></select></Field>
      {f.type === 'income_multiplier' ? <Field label="Множитель (1–10)"><input inputMode="decimal" value={f.multiplier} onChange={(e) => setF({ ...f, multiplier: e.target.value })} /></Field>
        : <Field label="Награда, LAVE"><input inputMode="decimal" value={f.reward} onChange={(e) => setF({ ...f, reward: e.target.value })} /></Field>}
      <Field label="Описание" wide><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <Field label="Начало"><input type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></Field>
      <Field label="Конец"><input type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} /></Field>
    </div>
    <button type="button" className="primary" onClick={create}>Создать</button>
    <h3>События</h3>
    <Table head={['Название', 'Тип', 'Эффект', 'Начало', 'Конец', 'Статус', '']}>
      {rows.map((e) => { const live = Date.parse(e.starts_at) <= now && Date.parse(e.ends_at) > now; return <tr key={e.id}>
        <td><b>{e.title}</b></td><td>{e.type === 'gift' ? 'Подарок' : 'Множитель'}</td><td>{e.type === 'gift' ? `${lave(e.reward)} LAVE` : `×${e.multiplier_pct / 100}`}</td>
        <td>{when(e.starts_at)}</td><td>{when(e.ends_at)}</td><td>{live ? <span className="tag on">идёт</span> : Date.parse(e.ends_at) <= now ? <span className="tag">завершено</span> : <span className="tag">ожидает</span>}</td>
        <td className="right">{Date.parse(e.ends_at) > now && <button type="button" className="danger" onClick={async () => { if (await run(() => api('POST', `/events/${e.id}/end`), 'Событие завершено')) void load(); }}>Завершить</button>}</td></tr>; })}
    </Table>
  </>;
}
