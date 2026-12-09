import { RARITIES, UNIT, type Rarity } from '../../shared/domain.ts';

const whole = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });

export const lave = (milli: number) => {
  const v = Math.floor(milli / UNIT);
  return v >= 1_000_000 ? compact.format(v) : whole.format(v);
};
export const rate = (milli: number) => (milli / UNIT).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
export const percent = (x: number) => `${(x * 100).toLocaleString('ru-RU', { maximumFractionDigits: x < 0.001 ? 3 : x < 0.1 ? 2 : 1 })}%`;
export const duration = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
};
export const date = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
export const rarityRank = (r: Rarity) => RARITIES.indexOf(r);
export const plural = (n: number, one: string, few: string, many: string) => {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
};
