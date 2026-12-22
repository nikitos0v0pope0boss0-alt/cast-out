import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError, api, hasToken, lave, setToken } from './api.ts';
import { Cases } from './Cases.tsx';
import { Events } from './Events.tsx';
import { Posts } from './Posts.tsx';
import { Items } from './Items.tsx';
import { Payments, Transactions } from './Money.tsx';
import { Players } from './Players.tsx';
import { Settings } from './Settings.tsx';
import { NotifyProvider, useNotify } from './ui.tsx';

const PAGES = { stats: ['Обзор', Stats], items: ['Предметы', Items], cases: ['Кейсы', Cases], players: ['Игроки', Players], tx: ['Транзакции', Transactions], pay: ['Платежи', Payments], events: ['События', Events], posts: ['Посты', Posts], settings: ['Настройки', Settings] } as const;
type Page = keyof typeof PAGES;

function Stats() {
  const [s, setS] = useState<Record<string, number> | null>(null);
  useEffect(() => { void api('GET', '/stats').then(setS); }, []);
  if (!s) return <p className="muted">Загрузка…</p>;
  const tile = (label: string, v: string) => <div className="tile"><small>{label}</small><b>{v}</b></div>;
  return <div className="tiles">{tile('Игроков', String(s.players))}{tile('Активны за сутки', String(s.active_day))}{tile('Открыто кейсов', String(s.openings))}
    {tile('Апгрейдов', String(s.upgrades))}{tile('LAVE у игроков', lave(s.supply))}{tile('Получено Stars (боевые)', String(s.stars))}</div>;
}

function Login({ onDone }: { onDone: () => void }) {
  const notify = useNotify();
  const [value, setValue] = useState('');
  const submit = async () => {
    setToken(value.trim());
    try { await api('GET', '/stats'); onDone(); } catch (e) { setToken(''); notify(e instanceof ApiError && e.status === 401 ? 'Неверный токен' : (e as Error).message, true); }
  };
  return (
    <form className="login" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h1>CAST OUTFIT</h1><p className="muted">Админ-панель. Токен берётся из переменной окружения ADMIN_TOKEN на сервере.</p>
      <input type="password" autoFocus placeholder="ADMIN_TOKEN" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" />
      <button type="submit" className="primary" disabled={!value.trim()}>Войти</button>
    </form>
  );
}

function Panel() {
  const [authed, setAuthed] = useState(hasToken());
  const [page, setPage] = useState<Page>('stats');
  useEffect(() => { if (authed) void api('GET', '/stats').catch((e) => e instanceof ApiError && e.status === 401 && (setToken(''), setAuthed(false))); }, []);
  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  const Body = PAGES[page][1];
  return (
    <div className="shell">
      <nav><b className="brand">CAST OUTFIT<small>admin</small></b>
        {(Object.keys(PAGES) as Page[]).map((k) => <button type="button" key={k} className={k === page ? 'active' : ''} onClick={() => setPage(k)}>{PAGES[k][0]}</button>)}
        <button type="button" className="exit" onClick={() => { setToken(''); setAuthed(false); }}>Выйти</button></nav>
      <main><h1>{PAGES[page][0]}</h1><Body /></main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<NotifyProvider><Panel /></NotifyProvider>);
