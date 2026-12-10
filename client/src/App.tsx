import { useEffect, useState } from 'react';
import { DEFAULT_CHARACTER } from '../../shared/domain.ts';
import { tg } from './api.ts';
import { CharacterEditor } from './components/CharacterEditor.tsx';
import { Icon, Logo, Sheet } from './components/ui.tsx';
import { lave, rate } from './format.ts';
import { Account } from './screens/Account.tsx';
import { Cases } from './screens/Cases.tsx';
import { Collection } from './screens/Collection.tsx';
import { Home } from './screens/Home.tsx';
import { Games } from './screens/Games.tsx';
import { Outfits } from './screens/Outfits.tsx';
import { Upgrader } from './screens/Upgrader.tsx';
import { StoreProvider, useLiveBalance, useStore, type Tab } from './store.tsx';

const TABS: [Tab, string][] = [['home', 'Главная'], ['cases', 'Кейсы'], ['collection', 'Коллекция'], ['outfits', 'Аутфиты'], ['upgrader', 'Апгрейдер'], ['games', 'Игры'], ['account', 'Аккаунт']];
const SCREENS = { home: Home, cases: Cases, collection: Collection, outfits: Outfits, upgrader: Upgrader, games: Games, account: Account };

function TopBar() {
  const { state, go } = useStore();
  const balance = useLiveBalance();
  return (
    <header className="topbar">
      <Logo />
      <button type="button" className="who" onClick={() => go('account')}><b>{state.profile.nickname}</b><small>LVL {state.profile.level}</small></button>
      <div className="balance"><b data-test="balance">{lave(balance)}</b><small>LAVE</small></div>
    </header>
  );
}

function Onboarding() {
  const { act, busy, state } = useStore();
  const suggested = (tg()?.initDataUnsafe?.user?.username ?? '').slice(0, 18);
  return (
    <main className="onboarding">
      <header><Logo /><p>Создай персонажа. Тебя ждут стартовые LAVE и бесплатный кейс.</p></header>
      <CharacterEditor initial={state.character ?? DEFAULT_CHARACTER} nickname={suggested} submitLabel="Войти в игру" busy={busy}
        onSubmit={(character, nickname) => act('POST', '/api/register', { character, nickname })} />
    </main>
  );
}

function Shell() {
  const { state, tab, go } = useStore();
  const [offline, setOffline] = useState(state.offlineEarned);
  useEffect(() => { if (state.offlineEarned > 0) setOffline(state.offlineEarned); }, [state.offlineEarned]);
  if (!state.character) return <Onboarding />;
  const Screen = SCREENS[tab];
  return (
    <div className="app">
      <TopBar />
      <main className="screen" key={tab}><Screen /></main>
      <nav className="tabbar">{TABS.map(([id, label]) => <button type="button" key={id} data-tab={id} className={tab === id ? 'active' : ''} aria-current={tab === id} onClick={() => go(id)}><Icon name={id} /><span>{label}</span></button>)}</nav>
      {offline >= 1000 && <Sheet title="С возвращением" onClose={() => setOffline(0)}>
        <div className="offline"><small>Пока тебя не было, образ заработал</small><strong>+{lave(offline)}</strong><small>LAVE · сейчас +{rate(state.profile.effectiveRate)}/сек</small></div>
        <button type="button" className="btn primary wide" onClick={() => setOffline(0)}>Отлично</button>
      </Sheet>}
    </div>
  );
}

export function App() {
  useEffect(() => {
    const app = tg();
    if (!app) return;
    app.ready(); app.expand();
    try { app.setHeaderColor('#0a0a0c'); app.setBackgroundColor('#0a0a0c'); app.disableVerticalSwipes?.(); } catch { /* старый клиент */ }
  }, []);
  return (
    <StoreProvider splash={(error, retry) => <div className="splash"><Logo />{error ? <><p>{error}</p><button type="button" className="btn primary" onClick={retry}>Повторить</button></> : <div className="loader" />}</div>}>
      <Shell />
    </StoreProvider>
  );
}
