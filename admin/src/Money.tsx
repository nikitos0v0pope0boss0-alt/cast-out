import { useEffect, useState } from 'react';
import { api, lave, when } from './api.ts';
import { Table, useRun } from './ui.tsx';

interface Tx { id: number; nickname: string; type: string; amount: number; balance_after: number; meta: Record<string, unknown>; created_at: string; user_id: number }
interface Pay { id: string; nickname: string; title: string; stars: number; mode: string; status: string; charge_id: string | null; created_at: string }

export function Transactions() {
  const [rows, setRows] = useState<Tx[]>([]);
  const [uid, setUid] = useState('');
  const load = () => api<Tx[]>('GET', `/transactions${/^\d+$/.test(uid) ? `?userId=${uid}` : ''}`).then(setRows);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [uid]);
  return <>
    <div className="toolbar"><input placeholder="ID игрока (пусто — все)" inputMode="numeric" value={uid} onChange={(e) => setUid(e.target.value)} /><button type="button" onClick={load}>Обновить</button></div>
    <Table head={['Время', 'Игрок', 'Тип', 'Сумма', 'Баланс после', 'Детали']}>
      {rows.map((t) => <tr key={t.id}><td>{when(t.created_at)}</td><td>{t.nickname} <small className="muted">#{t.user_id}</small></td><td>{t.type}</td>
        <td className={t.amount > 0 ? 'plus' : t.amount < 0 ? 'minus' : ''}>{t.amount ? lave(t.amount) : '—'}</td><td>{lave(t.balance_after)}</td>
        <td className="muted">{Object.values(t.meta).filter((v) => typeof v !== 'object').join(' · ')}</td></tr>)}
    </Table>
  </>;
}

export function Payments() {
  const run = useRun();
  const [rows, setRows] = useState<Pay[]>([]);
  const load = () => api<Pay[]>('GET', '/payments').then(setRows);
  useEffect(() => { void load(); }, []);
  return <>
    <p className="muted">Платежи Telegram Stars. Тестовые платежи помечены «test» и не имеют отношения к реальным деньгам.</p>
    <Table head={['Время', 'Игрок', 'Товар', 'Stars', 'Режим', 'Статус', 'Charge ID', '']}>
      {rows.map((p) => <tr key={p.id}><td>{when(p.created_at)}</td><td>{p.nickname}</td><td>{p.title}</td><td>{p.stars}</td><td>{p.mode}</td>
        <td><span className={p.status === 'paid' ? 'tag on' : p.status === 'refunded' ? 'tag off' : 'tag'}>{p.status}</span></td><td className="muted">{p.charge_id ?? '—'}</td>
        <td className="right">{p.status === 'paid' && <button type="button" className="danger" onClick={async () => { if (window.confirm('Вернуть Stars и забрать вещь?') && await run(() => api('POST', `/payments/${p.id}/refund`), 'Возврат выполнен')) void load(); }}>Возврат</button>}</td></tr>)}
    </Table>
  </>;
}
