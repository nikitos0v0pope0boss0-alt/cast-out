import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Catalog, Category, ItemDef, OwnedItem, PlayerState, Slots } from '../../shared/domain.ts';
import { ApiError, haptic, login, request } from './api.ts';
import type { Worn } from './three/character.ts';

export type Tab = 'home' | 'games' | 'collection' | 'outfits' | 'account';
/** Внутри вкладки «Игры»: список, кейсы или апгрейдер. */
export type GameView = 'menu' | 'cases' | 'upgrader' | 'dice' | 'tapper' | 'rate';

interface Store {
  catalog: Catalog;
  state: PlayerState;
  items: Map<number, ItemDef>;
  owned: Map<number, OwnedItem>;
  receivedAt: number;
  busy: boolean;
  tab: Tab;
  go: (tab: Tab | 'cases' | 'upgrader') => void;
  gameView: GameView;
  setGameView: (v: GameView) => void;
  upgradeSource: number | null;
  startUpgrade: (userItemId: number) => void;
  /** Действие на сервере, возвращающее { result, state }. */
  act: <T = unknown>(method: string, path: string, body?: unknown) => Promise<T | undefined>;
  apply: (s: PlayerState) => void;
  refresh: () => Promise<void>;
  reloadCatalog: () => Promise<void>;
  toast: (message: string, kind?: 'ok' | 'error') => void;
  worn: (slots: Slots | undefined) => Worn;
}

const Ctx = createContext<Store | null>(null);
export const useStore = () => useContext(Ctx)!;

export function StoreProvider({ children, splash }: { children: ReactNode; splash: (error: string | null, retry: () => void) => ReactNode }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [state, setState] = useState<PlayerState | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<{ id: number; message: string; kind: 'ok' | 'error' }[]>([]);
  const [pending, setPending] = useState(0);
  const [tab, setTab] = useState<Tab>('home');
  const [gameView, setGameView] = useState<GameView>('menu');
  const [upgradeSource, setUpgradeSource] = useState<number | null>(null);
  const latest = useRef('');

  const toast = useCallback((message: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Math.random();
    setToasts((t) => [...t.slice(-2), { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);

  /** Ответы могут прийти не по порядку — берём только более свежее состояние. */
  const apply = useCallback((s: PlayerState) => {
    if (s.serverTime < latest.current) return;
    latest.current = s.serverTime;
    setState(s); setReceivedAt(performance.now());
  }, []);

  const boot = useCallback(async () => {
    setError(null);
    try { const r = await login(); setCatalog(r.catalog); apply(r.state); }
    catch (e) { setError((e as Error).message); }
  }, [apply]);

  const refresh = useCallback(async () => {
    try { apply(await request<PlayerState>('GET', '/api/state')); }
    catch (e) { if (e instanceof ApiError && e.code === 'banned') { setState(null); setError(e.message); } }
  }, [apply]);

  const reloadCatalog = useCallback(async () => { try { setCatalog(await request<Catalog>('GET', '/api/catalog')); } catch { /* повторим позже */ } }, []);

  const act = useCallback(async <T,>(method: string, path: string, body?: unknown): Promise<T | undefined> => {
    setPending((n) => n + 1);
    try {
      const r = await request<{ result: T; state: PlayerState }>(method, path, body);
      apply(r.state);
      return (r.result ?? true) as T;
    } catch (e) {
      haptic('error'); toast((e as Error).message, 'error');
      if (e instanceof ApiError && ['price_changed', 'chance_changed', 'empty_case'].includes(e.code)) await reloadCatalog();
      await refresh();
      return undefined;
    } finally { setPending((n) => n - 1); }
  }, [apply, toast, refresh, reloadCatalog]);

  useEffect(() => { void boot(); }, [boot]);
  useEffect(() => {
    if (!catalog) return;
    const tick = () => { if (!document.hidden) { void refresh(); } };
    const a = setInterval(tick, 30_000), b = setInterval(reloadCatalog, 180_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(a); clearInterval(b); document.removeEventListener('visibilitychange', tick); };
  }, [!!catalog, refresh, reloadCatalog]);

  const items = useMemo(() => new Map(catalog?.items.map((i) => [i.id, i])), [catalog]);
  const owned = useMemo(() => new Map(state?.inventory.map((i) => [i.id, i])), [state]);

  // Новый предмет, добавленный администратором, ещё не в каталоге — подгружаем.
  useEffect(() => { if (catalog && state?.inventory.some((i) => !items.has(i.itemId))) void reloadCatalog(); }, [state, items]);

  const worn = useCallback((slots: Slots | undefined) => {
    const out: Worn = {};
    for (const [cat, id] of Object.entries(slots ?? {})) {
      const def = items.get(owned.get(id as number)?.itemId ?? -1);
      if (def) out[cat as Category] = def.art;
    }
    return out;
  }, [items, owned]);

  const toastsView = <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.message}</div>)}</div>;
  if (!catalog || !state) return <>{splash(error, boot)}{toastsView}</>;

  return (
    <Ctx.Provider value={{
      catalog, state, items, owned, receivedAt, busy: pending > 0, tab, upgradeSource, gameView, setGameView,
      go: (t) => { if (t === 'cases' || t === 'upgrader') { setGameView(t); setTab('games'); } else setTab(t); },
      startUpgrade: (id) => { setUpgradeSource(id); setGameView('upgrader'); setTab('games'); },
      act, apply, refresh, reloadCatalog, toast, worn,
    }}>
      {children}{toastsView}
    </Ctx.Provider>
  );
}

/** Перерисовка по таймеру — только там, где что-то «тикает». */
export function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, [ms]);
}

/** Баланс для отображения: серверный + доход с момента ответа. Настоящий баланс считает только сервер. */
export function useLiveBalance() {
  const { state, receivedAt } = useStore();
  useTick(250);
  const elapsed = Math.min((performance.now() - receivedAt) / 1000, state.profile.offlineCapSec);
  return state.profile.balance + state.profile.effectiveRate * Math.max(0, elapsed);
}
