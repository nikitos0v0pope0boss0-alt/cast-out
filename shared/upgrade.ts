/** Формула апгрейда. Клиент использует её только для предпросмотра; решение принимает сервер. */
export const PPM = 1_000_000;

export interface UpgradeRules { houseEdge: number; minChance: number; maxChance: number }

export function quoteChance(rules: UpgradeRules, inputValue: number, targetValue: number, stake: number): { ppm: number } | { error: string } {
  if (!Number.isSafeInteger(stake) || stake < 0) return { error: 'Неверная доплата' };
  if (targetValue <= inputValue) return { error: 'Цель должна быть дороже отдаваемой вещи' };
  const raw = ((inputValue + stake) / targetValue) * (1 - rules.houseEdge);
  if (raw < rules.minChance) return { error: 'Шанс слишком мал — добавь LAVE или выбери цель дешевле' };
  if (stake > 0 && ((inputValue + stake - 1000) / targetValue) * (1 - rules.houseEdge) >= rules.maxChance)
    return { error: 'Доплата больше нужной: шанс уже максимальный' };
  return { ppm: Math.floor(Math.min(raw, rules.maxChance) * PPM) };
}

/** Максимальная осмысленная доплата (до потолка шанса). */
export function maxStake(rules: UpgradeRules, inputValue: number, targetValue: number): number {
  return Math.max(0, Math.floor(((rules.maxChance * targetValue) / (1 - rules.houseEdge) - inputValue) / 1000) * 1000);
}
