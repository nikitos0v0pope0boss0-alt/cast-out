import { useCallback, useEffect, useState } from 'react';
import { CATEGORIES, DEFAULT_CHARACTER, type LeaderboardKind, type LeaderRow, type PlayerState } from '../../../shared/domain.ts';
import { request, tg } from '../api.ts';
import { CharacterEditor } from '../components/CharacterEditor.tsx';
import { Chips, ItemImage, Sheet } from '../components/ui.tsx';
import { date, lave, plural, rate } from '../format.ts';
import { useLiveBalance, useStore } from '../store.tsx';
import { portrait } from '../three/thumbs.ts';

type Section = 'stats' | 'rating' | 'friends' | 'shop' | 'history';

function useRemote<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => request<T>('GET', path).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)), [path]);
  useEffect(() => { setData(null); void load(); }, [load]);
  return { data, error, load };
}

const Loading = ({ error, retry }: { error: string; retry: () => void }) => (
  <div className="empty">{error ? <><p>{error}</p><button type="button" className="btn" onClick={retry}>Повторить</button></> : <p>Загрузка…</p>}</div>
);

function Rating() {
  const [kind, setKind] = useState<LeaderboardKind>('income');
  const { data, error, load } = useRemote<{ top: LeaderRow[]; me: LeaderRow | null }>(`/api/leaderboard?kind=${kind}`);
  const score = (v: number) => kind === 'income' ? `${rate(v)}/с` : kind === 'value' ? lave(v) : kind === 'level' ? `ур. ${v}` : `${v} шт.`;
  const row = (r: LeaderRow, key: string) => <li key={key} className={r.me ? 'me' : ''}><i>{r.rank}</i><b>{r.nickname}</b><span>{score(r.score)}</span></li>;
  return <>
    <Chips value={kind} options={[['income', 'Доход'], ['value', 'Коллекция'], ['legendary', 'Легендарные+'], ['level', 'Уровень']]} onChange={setKind} />
    {!data ? <Loading error={error} retry={load} /> : <>
      <ol className="board">{data.top.map((r) => row(r, String(r.rank)))}</ol>
      {data.me && !data.top.some((r) => r.me) && <ol className="board">{row(data.me, 'me')}</ol>}
    </>}
  </>;
}

interface Referrals {
  link: string; invited: number; rewarded: number; earned: number;
  rules: { referrerReward: number; refereeReward: number; requiredPaidCases: number; requiredAgeSec: number };
  list: { nickname: string; status: string; paidCases: number; reward: number }[];
}

function Friends() {
  const { toast } = useStore();
  const { data, error, load } = useRemote<Referrals>('/api/referrals');
  if (!data) return <Loading error={error} retry={load} />;
  const r = data.rules;
  const share = () => {
    const url = `https://t.me/share/url?url=${encodeURIComponent(data.link)}&text=${encodeURIComponent('Собери свой аутфит в CAST OUTFIT')}`;
    tg()?.openTelegramLink ? tg().openTelegramLink(url) : window.open(url, '_blank', 'noopener');
  };
  const copy = async () => { try { await navigator.clipboard.writeText(data.link); toast('Ссылка скопирована'); } catch { toast('Выдели ссылку и скопируй вручную', 'error'); } };
  return <>
    <div className="panel">
      <p>Ты получишь <b>{lave(r.referrerReward)} LAVE</b>, а друг <b>{lave(r.refereeReward)} LAVE</b>, когда он откроет {r.requiredPaidCases} {plural(r.requiredPaidCases, 'платный кейс', 'платных кейса', 'платных кейсов')} и его аккаунту исполнится {Math.round(r.requiredAgeSec / 3600)} ч.</p>
      <input className="link" readOnly value={data.link} onFocus={(e) => e.target.select()} aria-label="Реферальная ссылка" />
      <div className="actions"><button type="button" className="btn primary" onClick={share}>Пригласить</button><button type="button" className="btn" onClick={copy}>Копировать</button></div>
    </div>
    <div className="stats three"><div><small>Приглашено</small><b>{data.invited}</b></div><div><small>С наградой</small><b>{data.rewarded}</b></div><div><small>Бонусов</small><b>{lave(data.earned)}</b></div></div>
    {data.list.length === 0 ? <div className="empty"><p>Пока никого. Отправь ссылку другу.</p></div> : <ul className="list">{data.list.map((f) => <li key={f.nickname}>
      <b>{f.nickname}</b><span>{f.status === 'rewarded' ? `+${lave(f.reward)}` : f.status === 'rejected' ? 'не засчитано' : `кейсы ${Math.min(f.paidCases, r.requiredPaidCases)}/${r.requiredPaidCases}`}</span></li>)}</ul>}
  </>;
}

interface Shop {
  mode: 'off' | 'test' | 'live';
  products: { id: number; title: string; description: string; stars: number; itemId: number; owned: boolean }[];
  history: { id: string; title: string; stars: number; status: string; mode: string; createdAt: string }[];
}

function ShopSection() {
  const { items, act, refresh, toast, reloadCatalog } = useStore();
  const { data, error, load } = useRemote<Shop>('/api/shop');
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} retry={load} />;
  const buy = async (productId: number, stars: number, title: string) => {
    setBusy(true);
    try {
      const inv = await request<{ paymentId: string; mode: string; invoiceLink: string | null }>('POST', '/api/shop/invoice', { productId });
      if (inv.mode === 'test') {
        if (window.confirm(`ТЕСТОВЫЙ ПЛАТЁЖ: «${title}» за ${stars} ⭐. Настоящие Stars не списываются. Подтвердить?`) && await act('POST', '/api/shop/test-pay', { paymentId: inv.paymentId })) toast('Покупка зачислена (тест)');
      } else if (tg()?.openInvoice) {
        await new Promise<void>((done) => tg().openInvoice(inv.invoiceLink, (status: string) => {
          if (status === 'paid') toast('Оплата прошла, зачисляем…');
          done();
        }));
        // Зачисляет сервер по webhook — ждём обновления.
        for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 1500)); await refresh(); await load(); }
      } else toast('Оплата доступна только внутри Telegram', 'error');
      await reloadCatalog(); await load();
    } catch (e) { toast((e as Error).message, 'error'); }
    finally { setBusy(false); }
  };
  return <>
    {data.mode === 'test' && <p className="hint">Тестовый режим: настоящие Stars не списываются.</p>}
    {data.mode === 'off' && <p className="hint">Покупки пока отключены.</p>}
    <p className="hint">За Stars продаются только конкретные косметические вещи — без случайности.</p>
    {data.products.map((p) => { const item = items.get(p.itemId); return <article key={p.id} className="row-card">
      <span className="row-art">{item && <ItemImage item={item} />}</span>
      <div><b>{p.title}</b><p>{p.description}</p>{item && <small>+{rate(item.income)} LAVE/сек</small>}</div>
      <button type="button" className="btn small primary" disabled={busy || p.owned || data.mode === 'off'} onClick={() => buy(p.id, p.stars, p.title)}>{p.owned ? 'Куплено' : `${p.stars} ⭐`}</button>
    </article>; })}
    <h2>Покупки</h2>
    {data.history.length === 0 ? <div className="empty"><p>Покупок ещё не было.</p></div> : <ul className="list">{data.history.map((h) => <li key={h.id}><b>{h.title}<small>{date(h.createdAt)}{h.mode === 'test' ? ' · тест' : ''}</small></b><span>{h.status === 'refunded' ? 'возврат' : `${h.stars} ⭐`}</span></li>)}</ul>}
  </>;
}

const TX: Record<string, string> = {
  start_bonus: 'Стартовый бонус', case_open: 'Открытие кейса', free_case: 'Бесплатный кейс', sell: 'Продажа вещи', timed_bonus: 'Награда по таймеру',
  offline_income: 'Доход пока тебя не было', referral: 'Приглашённый друг', referral_welcome: 'Бонус за приглашение', upgrade_stake: 'Доплата в апгрейде',
  upgrade_win: 'Апгрейд: успех', upgrade_loss: 'Апгрейд: сгорело', upgrade_refund: 'Возврат после апгрейда', event: 'Событие', admin_grant: 'Начисление от команды',
  stars_purchase: 'Покупка за Stars', stars_refund: 'Возврат Stars',
};

function History() {
  const { data, error, load } = useRemote<{ id: number; type: string; amount: number; createdAt: string; meta: Record<string, string> }[]>('/api/history');
  if (!data) return <Loading error={error} retry={load} />;
  return <ul className="list">{data.map((t) => <li key={t.id}>
    <b>{TX[t.type] ?? t.type}<small>{[date(t.createdAt), t.meta.case ?? t.meta.item ?? t.meta.target ?? t.meta.product ?? t.meta.event].filter(Boolean).join(' · ')}</small></b>
    <span className={t.amount > 0 ? 'plus' : ''}>{t.amount ? `${t.amount > 0 ? '+' : '−'}${lave(Math.abs(t.amount))}` : '—'}</span></li>)}</ul>;
}

export function Account() {
  const { state, worn, act, busy, toast } = useStore();
  const balance = useLiveBalance();
  const [section, setSection] = useState<Section>('stats');
  const [editing, setEditing] = useState(false);
  const p = state.profile;
  const character = state.character ?? DEFAULT_CHARACTER;
  const slots = state.outfits.find((o) => o.id === state.activeOutfitId)?.slots;
  const progress = (p.xp - p.levelXp) / (p.nextLevelXp - p.levelXp);
  const stat = (label: string, value: string) => <div><small>{label}</small><b>{value}</b></div>;
  const avatar = portrait(character, worn(slots));
  return (
    <div className="page">
      <div className="profile">
        <span className="avatar">{avatar && <img src={avatar} alt="Аватар персонажа" />}</span>
        <div>
          <h1>{p.nickname}</h1>
          <p>{character.name} · {character.age} · уровень {p.level}</p>
          <div className="xp"><i style={{ width: `${Math.min(100, progress * 100)}%` }} /></div>
          <small>{p.xp - p.levelXp} / {p.nextLevelXp - p.levelXp} XP</small>
        </div>
      </div>
      <button type="button" className="btn wide" onClick={() => setEditing(true)}>Изменить внешность</button>
      <Chips value={section} options={[['stats', 'Обзор'], ['rating', 'Рейтинг'], ['friends', 'Друзья'], ['shop', 'Магазин ⭐'], ['history', 'История']]} onChange={setSection} />
      {section === 'stats' && <div className="stats">
        {stat('Баланс', `${lave(balance)} LAVE`)}{stat('Доход', `${rate(p.effectiveRate)} LAVE/сек`)}
        {stat('Стоимость коллекции', `${lave(p.collectionValue)} LAVE`)}{stat('Открыто кейсов', String(p.casesOpened))}
        {stat('Собрано предметов', String(p.itemsCount))}{stat('Легендарные и выше', String(p.legendaryCount))}
        {stat('Место по доходу', `#${p.rank}`)}{stat('Офлайн-доход копится', `до ${Math.round(p.offlineCapSec / 3600)} ч`)}
        {stat('Слотов занято', `${Object.keys(slots ?? {}).length} из ${CATEGORIES.length}`)}{stat('Образов', String(state.outfits.length))}
      </div>}
      {section === 'rating' && <Rating />}
      {section === 'friends' && <Friends />}
      {section === 'shop' && <ShopSection />}
      {section === 'history' && <History />}
      {editing && <Sheet title="Внешность" onClose={() => setEditing(false)}>
        <CharacterEditor initial={character} nickname={p.nickname} worn={worn(slots)} submitLabel="Сохранить" busy={busy}
          onSubmit={async (c, nickname) => { if (await act<PlayerState>('PATCH', '/api/profile', { character: c, nickname })) { toast('Сохранено'); setEditing(false); } }} />
      </Sheet>}
    </div>
  );
}
