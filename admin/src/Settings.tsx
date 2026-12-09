import { useEffect, useState } from 'react';
import { RARITIES } from '../../shared/domain.ts';
import { api } from './api.ts';
import { Field, useRun } from './ui.tsx';

type Cfg = any;
/** Поля, где значение хранится в миллилавах, показываются в LAVE. */
const MONEY = new Set(['startBalance', 'bonusAmount', 'referrerReward', 'refereeReward']);

const LABELS: Record<string, [string, string]> = {
  'economy.startBalance': ['Стартовый баланс, LAVE', ''], 'economy.starterFreeCases': ['Бесплатных кейсов при старте', ''],
  'economy.freeCaseSlug': ['Slug бесплатного кейса', 'Какой кейс открывается бесплатно'], 'economy.bonusAmount': ['Награда по таймеру, LAVE', ''],
  'economy.bonusIntervalSec': ['Интервал награды, сек', '10800 = 3 часа'], 'economy.offlineCapSec': ['Лимит офлайн-дохода, сек', '43200 = 12 часов'],
  'economy.sellRate': ['Доля цены при продаже (0–0.9)', 'Должна быть ниже окупаемости кейсов'], 'economy.maxOutfits': ['Макс. образов у игрока', ''],
  'upgrade.houseEdge': ['Комиссия апгрейдера (0–0.9)', 'Шанс = (цена вещи + доплата) / цена цели × (1 − комиссия)'], 'upgrade.minChance': ['Мин. шанс (0–1)', ''],
  'upgrade.maxChance': ['Макс. шанс (0–1)', ''], 'upgrade.failureRefundPct': ['Возврат при неудаче (0–0.9)', 'Доля стоимости сгоревшей вещи'],
  'referral.referrerReward': ['Награда пригласившему, LAVE', ''], 'referral.refereeReward': ['Награда приглашённому, LAVE', ''],
  'referral.requiredPaidCases': ['Платных кейсов для зачёта', ''], 'referral.requiredAgeSec': ['Возраст аккаунта для зачёта, сек', '86400 = сутки'],
  'referral.dailyCapPerReferrer': ['Лимит наград в сутки', 'Защита от накрутки'],
};

export function Settings() {
  const run = useRun();
  const [cfg, setCfg] = useState<Cfg | null>(null);
  useEffect(() => { void api('GET', '/config').then(setCfg); }, []);
  if (!cfg) return <p className="muted">Загрузка…</p>;
  const setPath = (group: string, key: string, raw: string | boolean) => setCfg((c: Cfg) => ({ ...c, [group]: { ...c[group], [key]: raw } }));
  const show = (group: string, key: string) => { const v = cfg[group][key]; return MONEY.has(key) ? String(v / 1000) : String(v); };
  const save = async () => {
    const out: Cfg = JSON.parse(JSON.stringify(cfg));
    for (const [group, fields] of Object.entries(out) as [string, Record<string, unknown>][]) {
      if (group === 'rarities') { for (const r of RARITIES) out.rarities[r].defaultWeight = Math.round(Number(String(fields[r] && (fields[r] as any).defaultWeight).replace(',', '.'))); continue; }
      for (const [k, v] of Object.entries(fields)) {
        if (typeof v === 'boolean' || k === 'freeCaseSlug') continue;
        const n = Number(String(v).replace(',', '.'));
        (fields as any)[k] = MONEY.has(k) ? Math.round(n * 1000) : n;
      }
    }
    if (await run(() => api('PUT', '/config', out), 'Настройки сохранены')) setCfg(await api('GET', '/config'));
  };
  return <>
    {(['economy', 'upgrade', 'referral'] as const).map((g) => <section key={g}>
      <h3>{{ economy: 'Экономика', upgrade: 'Апгрейдер', referral: 'Рефералы' }[g]}</h3>
      <div className="form">{Object.entries(cfg[g]).map(([k, v]) => typeof v === 'boolean'
        ? <label key={k} className="check"><input type="checkbox" checked={v} onChange={(e) => setPath(g, k, e.target.checked)} /> Отклонять приглашения из одной сети</label>
        : <Field key={k} label={LABELS[`${g}.${k}`]?.[0] ?? k}><input value={show(g, k)} onChange={(e) => setPath(g, k, e.target.value)} />{LABELS[`${g}.${k}`]?.[1] && <small className="muted">{LABELS[`${g}.${k}`]![1]}</small>}</Field>)}</div>
    </section>)}
    <section><h3>Редкости: цвет и стартовый вес</h3>
      <p className="muted">Вес по умолчанию подставляется в новые кейсы. Веса существующих кейсов правятся в разделе «Кейсы».</p>
      <div className="weights">{RARITIES.map((r) => <label key={r}><span><i className="dot" style={{ background: cfg.rarities[r].color }} />{r}</span>
        <input type="color" value={cfg.rarities[r].color} onChange={(e) => setCfg({ ...cfg, rarities: { ...cfg.rarities, [r]: { ...cfg.rarities[r], color: e.target.value } } })} />
        <input inputMode="numeric" value={cfg.rarities[r].defaultWeight} onChange={(e) => setCfg({ ...cfg, rarities: { ...cfg.rarities, [r]: { ...cfg.rarities[r], defaultWeight: e.target.value } } })} /></label>)}</div>
    </section>
    <button type="button" className="primary" onClick={save}>Сохранить настройки</button>
  </>;
}
