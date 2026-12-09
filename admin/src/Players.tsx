import { useEffect, useState } from 'react';
import { api, lave, toMilli, when } from './api.ts';
import { Field, Modal, Table, useRun } from './ui.tsx';

interface PlayerRow { id: number; tg_id: number; tg_username: string | null; nickname: string | null; balance: number; income_rate: number; items_count: number; cases_opened: number; banned: boolean; created_at: string; last_seen: string }
interface Detail {
  player: PlayerRow & { ban_reason: string | null; referral_code: string };
  inventory: { id: number; name: string; rarity: string; source_label: string; bound: boolean }[];
  referrals: { nickname: string; status: string; reason: string | null }[];
}
interface Catalog { id: number; name: string; brand: string }

function Card({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const run = useRun();
  const [d, setD] = useState<Detail | null>(null);
  const [items, setItems] = useState<Catalog[]>([]);
  const [lv, setLv] = useState('');
  const [item, setItem] = useState('');
  const [cases, setCases] = useState('');
  const [reason, setReason] = useState('');
  const load = () => api<Detail>('GET', `/players/${id}`).then(setD);
  useEffect(() => { void load(); void api<Catalog[]>('GET', '/items').then(setItems); }, [id]);
  if (!d) return <Modal title="Игрок" onClose={onClose}><p className="muted">Загрузка…</p></Modal>;
  const p = d.player;
  const grant = async () => {
    const body = { ...(lv ? { lave: toMilli(lv) } : {}), ...(item ? { itemId: Number(item) } : {}), ...(cases ? { freeCases: Number(cases) } : {}) };
    if (!Object.keys(body).length) return;
    if (await run(() => api('POST', `/players/${id}/grant`, body), 'Награда выдана')) { setLv(''); setItem(''); setCases(''); void load(); onChanged(); }
  };
  const ban = async (banned: boolean) => { if (await run(() => api('POST', `/players/${id}/ban`, { banned, reason }), banned ? 'Заблокирован' : 'Разблокирован')) { void load(); onChanged(); } };
  return (
    <Modal title={`${p.nickname ?? 'Без ника'} · #${p.id}`} onClose={onClose}>
      <dl className="facts">
        <div><dt>Telegram</dt><dd>{p.tg_username ? `@${p.tg_username}` : '—'} · {p.tg_id}</dd></div>
        <div><dt>Баланс</dt><dd>{lave(p.balance)} LAVE</dd></div><div><dt>Доход</dt><dd>{lave(p.income_rate)}/с</dd></div>
        <div><dt>Регистрация</dt><dd>{when(p.created_at)}</dd></div><div><dt>Был в игре</dt><dd>{when(p.last_seen)}</dd></div>
        <div><dt>Реферальный код</dt><dd>{p.referral_code}</dd></div>
      </dl>
      <h3>Выдать тестовую награду</h3>
      <div className="form">
        <Field label="LAVE (можно отрицательное)"><input inputMode="decimal" value={lv} onChange={(e) => setLv(e.target.value)} /></Field>
        <Field label="Бесплатные кейсы"><input inputMode="numeric" value={cases} onChange={(e) => setCases(e.target.value)} /></Field>
        <Field label="Предмет" wide><select value={item} onChange={(e) => setItem(e.target.value)}><option value="">—</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.brand})</option>)}</select></Field>
      </div>
      <button type="button" className="primary" onClick={grant}>Выдать</button>
      <h3>Блокировка</h3>
      {p.banned && <p className="warn">Заблокирован: {p.ban_reason || 'без причины'}</p>}
      <div className="row-actions"><input placeholder="Причина" value={reason} onChange={(e) => setReason(e.target.value)} />
        {p.banned ? <button type="button" onClick={() => ban(false)}>Разблокировать</button> : <button type="button" className="danger" onClick={() => window.confirm('Заблокировать игрока?') && ban(true)}>Заблокировать</button>}</div>
      <h3>Рефералы · {d.referrals.length}</h3>
      <p className="muted">{d.referrals.map((r) => `${r.nickname ?? '—'} (${r.status}${r.reason ? `: ${r.reason}` : ''})`).join(', ') || 'Нет'}</p>
      <h3>Инвентарь · {d.inventory.length}</h3>
      <Table head={['Предмет', 'Редкость', 'Источник', '']}>{d.inventory.map((i) => <tr key={i.id}><td>{i.name}</td><td>{i.rarity}</td><td>{i.source_label}{i.bound ? ' 🔒' : ''}</td>
        <td className="right"><button type="button" className="danger" onClick={async () => { if (window.confirm(`Забрать «${i.name}»?`) && await run(() => api('DELETE', `/players/${id}/items/${i.id}`), 'Предмет изъят')) { void load(); onChanged(); } }}>Изъять</button></td></tr>)}</Table>
    </Modal>
  );
}

export function Players() {
  const [rows, setRows] = useState<PlayerRow[]>([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const load = () => api<PlayerRow[]>('GET', `/players?q=${encodeURIComponent(q)}`).then(setRows);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [q]);
  return <>
    <div className="toolbar"><input placeholder="Ник, @username или Telegram ID" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <Table head={['ID', 'Ник', 'Telegram', 'Баланс', 'Доход/с', 'Вещей', 'Кейсов', 'Статус', '']}>
      {rows.map((r) => <tr key={r.id}><td>{r.id}</td><td><b>{r.nickname ?? '—'}</b></td><td>{r.tg_username ? `@${r.tg_username}` : r.tg_id}</td><td>{lave(r.balance)}</td><td>{lave(r.income_rate)}</td>
        <td>{r.items_count}</td><td>{r.cases_opened}</td><td>{r.banned ? <span className="tag off">бан</span> : <span className="tag on">ок</span>}</td>
        <td className="right"><button type="button" onClick={() => setOpen(r.id)}>Открыть</button></td></tr>)}
    </Table>
    {open !== null && <Card id={open} onClose={() => setOpen(null)} onChanged={load} />}
  </>;
}
