import { useEffect, useRef, useState } from 'react';
import { RARITIES, type ItemDef, type PlayerState, type Rarity, type UpgradeQuote, type UpgradeResult } from '../../../shared/domain.ts';
import { maxStake, quoteChance } from '../../../shared/upgrade.ts';
import { haptic, request, requestId, retrying } from '../api.ts';
import { Chips, ItemCard, ItemImage, Sheet, rarityVar } from '../components/ui.tsx';
import { lave, percent } from '../format.ts';
import { useLiveBalance, useStore } from '../store.tsx';

const ARC = 2 * Math.PI * 88;

function Picked({ label, item, onClick, empty }: { label: string; item?: ItemDef; onClick: () => void; empty: string }) {
  const { catalog } = useStore();
  return (
    <button type="button" className={item ? 'pick filled' : 'pick'} style={item && rarityVar(catalog.rarities[item.rarity].color)} onClick={onClick}>
      <small>{label}</small>
      {item ? <><ItemImage item={item} /><b>{item.name}</b><span>{lave(item.baseValue)} LAVE</span></> : <><i>+</i><b>{empty}</b></>}
    </button>
  );
}

export function Upgrader() {
  const { state, catalog, items, owned, upgradeSource, apply, refresh, toast, reloadCatalog } = useStore();
  const balance = useLiveBalance();
  const [source, setSource] = useState<number | null>(upgradeSource);
  const [target, setTarget] = useState<number | null>(null);
  const [stake, setStake] = useState(0);
  const [picker, setPicker] = useState<'source' | 'target' | null>(null);
  const [rarity, setRarity] = useState<Rarity | 'all'>('all');
  const [multiplier, setMultiplier] = useState<number>(3);
  const [quote, setQuote] = useState<UpgradeQuote | null>(null);
  const [problem, setProblem] = useState('');
  const [phase, setPhase] = useState<'idle' | 'spin' | 'done'>('idle');
  const [outcome, setOutcome] = useState<{ r: UpgradeResult; item: ItemDef; lost: ItemDef } | null>(null);
  const needle = useRef<SVGGElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const input = source === null ? undefined : items.get(owned.get(source)?.itemId ?? -1);
  const goal = target === null ? undefined : items.get(target);
  const stakeLimit = input && goal ? Math.min(maxStake(catalog.upgrade, input.baseValue, goal.baseValue), Math.floor(balance / 1000) * 1000) : 0;
  const preview = input && goal ? quoteChance(catalog.upgrade, input.baseValue, goal.baseValue, stake) : null;

  // Окончательный шанс всегда берём у сервера.
  useEffect(() => {
    setQuote(null); setProblem('');
    if (source === null || target === null || !owned.has(source)) return;
    let alive = true;
    const t = setTimeout(() => request<UpgradeQuote>('POST', '/api/upgrade/quote', { userItemId: source, targetItemId: target, stake })
      .then((q) => alive && setQuote(q)).catch((e) => alive && setProblem(e.message)), 220);
    return () => { alive = false; clearTimeout(t); };
  }, [source, target, stake, catalog]);

  const chance = quote?.chance ?? (preview && 'ppm' in preview ? preview.ppm / 1e6 : 0);
  const reset = () => { setPhase('idle'); setOutcome(null); needle.current?.getAnimations().forEach((a) => a.cancel()); };

  const run = async () => {
    if (!quote || source === null || !goal || !input) return;
    if (!window.confirm(`Шанс ${percent(quote.chance)}. При неудаче «${input.name}»${stake ? ` и ${lave(stake)} LAVE` : ''} сгорит. Продолжить?`)) return;
    reset(); setPhase('spin');
    const id = requestId();
    try {
      const res = await retrying(() => request<{ result: UpgradeResult; state: PlayerState }>('POST', '/api/upgrade', { userItemId: source, targetItemId: goal.id, stake, expectedChance: quote.chance, requestId: id }));
      // Стрелка останавливается ровно на числе, выпавшем на сервере: [0, chance) — зона успеха.
      needle.current!.animate([{ transform: 'rotate(0deg)' }, { transform: `rotate(${360 * 5 + res.result.roll * 360}deg)` }], { duration: 4200, easing: 'cubic-bezier(.1,.7,.1,1)', fill: 'forwards' });
      timer.current = setTimeout(() => {
        setOutcome({ r: res.result, item: goal, lost: input }); setPhase('done'); apply(res.state);
        setSource(res.result.newUserItemId); setTarget(null); setStake(0);
        haptic(res.result.success ? 'success' : 'error');
      }, 4350);
    } catch (e) { reset(); toast((e as Error).message, 'error'); await reloadCatalog(); await refresh(); }
  };

  const sources = state.inventory.filter((o) => !o.bound && items.has(o.itemId)).sort((a, b) => items.get(b.itemId)!.baseValue - items.get(a.itemId)!.baseValue);
  const droppable = new Set(catalog.cases.flatMap((c) => c.drops.map((d) => d.itemId)));
  const targets = catalog.items.filter((i) => droppable.has(i.id) && (!input || (i.baseValue >= input.baseValue * multiplier && i.baseValue <= input.baseValue * multiplier * 1.65)) && (rarity === 'all' || i.rarity === rarity))
    .sort((a, b) => a.baseValue - b.baseValue);
  const locked = phase === 'spin';

  return (
    <div className="page">
      <h1>Апгрейдер</h1>
      <p className="lead">Отдай вещь и попробуй получить более дорогую. При неудаче отданная вещь и доплата сгорают{catalog.upgrade.failureRefundPct ? `, возвращается ${percent(catalog.upgrade.failureRefundPct)} стоимости вещи` : ''}.</p>
      <div className={`dial ${phase === 'done' ? (outcome?.r.success ? 'win' : 'lose') : ''}`}>
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="88" className="dial-track" />
          <circle cx="100" cy="100" r="88" className="dial-win" strokeDasharray={`${ARC * (phase === 'done' ? outcome!.r.chance : chance)} ${ARC}`} transform="rotate(-90 100 100)" />
          <g ref={needle} className="needle"><path d="M100 22 94 3h12z" /></g>
        </svg>
        <div className="dial-center">
          {phase === 'done' ? <><strong data-test="upgrade-result">{outcome!.r.success ? 'УСПЕХ' : 'СГОРЕЛО'}</strong><ItemImage item={outcome!.r.success ? outcome!.item : outcome!.lost} /><small>{outcome!.r.success ? outcome!.item.name : outcome!.lost.name}</small></>
            : <><strong>{chance ? percent(chance) : '—'}</strong><small>{phase === 'spin' ? 'Улучшаем…' : 'шанс успеха'}</small></>}
        </div>
      </div>
      <div className="picks">
        <Picked label="Отдаёшь" item={input} empty="Выбрать вещь" onClick={() => !locked && (reset(), setPicker('source'))} />
        <span className="arrow">→</span>
        <Picked label="Получаешь" item={goal} empty="Выбрать цель" onClick={() => { if (locked) return; reset(); if (!input) { toast('Сначала выбери, что отдаёшь', 'error'); return; } setPicker('target'); }} />
      </div>
      {input && goal && <label className="field"><span>Доплата LAVE (повышает шанс)<b>{lave(stake)}</b></span>
        <input type="range" min={0} max={Math.max(0, stakeLimit)} step={1000} value={Math.min(stake, stakeLimit)} disabled={locked || stakeLimit <= 0} onChange={(e) => setStake(Number(e.target.value))} /></label>}
      {problem && <p className="hint error">{problem}</p>}
      <button type="button" className="btn primary wide" data-test="upgrade" disabled={!quote || locked || balance < stake} onClick={run}>
        {locked ? 'Улучшаем…' : quote ? `Улучшить · ${percent(quote.chance)}` : 'Улучшить'}
      </button>
      {picker === 'source' && <Sheet title="Что отдаёшь" onClose={() => setPicker(null)}>
        {sources.length === 0 ? <div className="empty"><p>Нет вещей для апгрейда. Открой кейс.</p></div>
          : <div className="grid">{sources.map((o) => <ItemCard key={o.id} item={items.get(o.itemId)!} note={lave(items.get(o.itemId)!.baseValue)} selected={o.id === source}
            equipped={state.outfits.some((f) => Object.values(f.slots).includes(o.id))} onClick={() => { setSource(o.id); setTarget(null); setStake(0); setPicker(null); }} />)}</div>}
      </Sheet>}
      {picker === 'target' && <Sheet title="Желаемый предмет" onClose={() => setPicker(null)}>
        <div className="multiplier-picks"><span>Цель по стоимости</span>{[2,3,5,10].map(m=><button type="button" key={m} className={multiplier===m?'active':''} onClick={()=>setMultiplier(m)}>x{m}</button>)}<label className="mult-custom"><span>x</span><input type="number" min={1.5} max={10} step={0.5} value={multiplier} aria-label="Свой множитель" onChange={(e)=>{const v=Number(e.target.value); if(v>=1.5&&v<=10) setMultiplier(v);}} /></label></div>
        <Chips value={rarity} options={[['all', 'Все'], ...RARITIES.map((r) => [r, catalog.rarities[r].label] as [Rarity, string])]} onChange={setRarity} />
        {targets.length === 0 ? <div className="empty"><p>Нет более дорогих вещей этой редкости.</p></div>
          : <div className="grid">{targets.map((i) => {
            const q = quoteChance(catalog.upgrade, input!.baseValue, i.baseValue, 0);
            return <ItemCard key={i.id} item={i} note={'ppm' in q ? percent(q.ppm / 1e6) : 'нужна доплата'} selected={i.id === target}
              onClick={() => { setTarget(i.id); const need = Math.ceil((catalog.upgrade.minChance * i.baseValue / (1 - catalog.upgrade.houseEdge) - input!.baseValue) / 1000) * 1000; setStake('ppm' in q ? 0 : Math.max(0, need)); setPicker(null); }} />;
          })}</div>}
      </Sheet>}
    </div>
  );
}
