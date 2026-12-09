import { useState } from 'react';
import { CATEGORIES, CATEGORY_LABELS, RARITIES, type ItemDef, type OwnedItem } from '../../../shared/domain.ts';
import { Icon, ItemCard, ItemSheet } from '../components/ui.tsx';
import { lave, plural, rarityRank } from '../format.ts';
import { useStore } from '../store.tsx';

type Sort = 'rarity' | 'category' | 'new' | 'value' | 'income' | 'count';
interface Group { item: ItemDef; copies: OwnedItem[] }

export function Collection() {
  const { state, items, catalog, go } = useStore();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('rarity');
  const [category, setCategory] = useState('');
  const [rarity, setRarity] = useState('');
  const [brand, setBrand] = useState('');
  const [source, setSource] = useState('');
  const [dupes, setDupes] = useState(false);
  const [detail, setDetail] = useState<number | null>(null);

  const groups = new Map<number, Group>();
  for (const o of state.inventory) {
    const item = items.get(o.itemId);
    if (!item) continue;
    const g = groups.get(o.itemId) ?? { item, copies: [] };
    g.copies.push(o); groups.set(o.itemId, g);
  }
  const all = [...groups.values()];
  const wornIds = new Set(Object.values(state.outfits.find((o) => o.id === state.activeOutfitId)?.slots ?? {}));
  const brands = [...new Set(all.map((g) => g.item.brand))].sort();
  const sources = [...new Map(state.inventory.map((o) => [o.caseId ? `case:${o.caseId}` : o.source, o.sourceLabel]))];
  const q = search.trim().toLowerCase();

  const list = all.filter((g) =>
    (!q || `${g.item.name} ${g.item.brand}`.toLowerCase().includes(q)) &&
    (!category || g.item.category === category) && (!rarity || g.item.rarity === rarity) && (!brand || g.item.brand === brand) &&
    (!source || g.copies.some((c) => (c.caseId ? `case:${c.caseId}` : c.source) === source)) && (!dupes || g.copies.length > 1),
  ).sort((a, b) => {
    const byRarity = rarityRank(b.item.rarity) - rarityRank(a.item.rarity) || b.item.baseValue - a.item.baseValue;
    if (sort === 'category') return CATEGORIES.indexOf(a.item.category) - CATEGORIES.indexOf(b.item.category) || byRarity;
    if (sort === 'new') return b.copies[0]!.id - a.copies[0]!.id;
    if (sort === 'value') return b.item.baseValue - a.item.baseValue;
    if (sort === 'income') return b.item.income - a.item.income;
    if (sort === 'count') return b.copies.length - a.copies.length || byRarity;
    return byRarity;
  });
  const duplicates = state.inventory.length - all.length;
  const filtered = !!(q || category || rarity || brand || source || dupes);
  const select = (label: string, value: string, set: (v: string) => void, options: [string, string][]) => (
    <select aria-label={label} value={value} onChange={(e) => set(e.target.value)} className={value ? 'on' : ''}>
      <option value="">{label}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );

  return (
    <div className="page">
      <h1>Коллекция</h1>
      <p className="lead">{state.inventory.length} {plural(state.inventory.length, 'вещь', 'вещи', 'вещей')} · уникальных {all.length} · дубликатов {duplicates} · {lave(state.profile.collectionValue)} LAVE</p>
      <label className="search"><Icon name="search" size={18} /><input type="search" placeholder="Поиск по названию и бренду" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      <div className="filters">
        <select aria-label="Сортировка" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="rarity">По редкости</option><option value="category">По категориям</option><option value="new">Сначала новые</option>
          <option value="value">По стоимости</option><option value="income">По доходу</option><option value="count">По количеству</option>
        </select>
        {select('Все категории', category, setCategory, CATEGORIES.map((c) => [c, CATEGORY_LABELS[c]]))}
        {select('Все редкости', rarity, setRarity, RARITIES.map((r) => [r, catalog.rarities[r].label]))}
        {select('Все бренды', brand, setBrand, brands.map((b) => [b, b]))}
        {select('Все источники', source, setSource, sources)}
        <button type="button" className={dupes ? 'chip active' : 'chip'} onClick={() => setDupes(!dupes)}>Дубликаты</button>
      </div>
      {list.length === 0
        ? <div className="empty"><p>{filtered ? 'Ничего не нашлось по этим фильтрам.' : 'Коллекция пока пуста. Начни с первого кейса.'}</p>
          <button type="button" className="btn primary" onClick={() => { if (filtered) { setSearch(''); setCategory(''); setRarity(''); setBrand(''); setSource(''); setDupes(false); } else go('cases'); }}>{filtered ? 'Сбросить фильтры' : 'К кейсам'}</button></div>
        : <div className="grid">{list.map((g) => <ItemCard key={g.item.id} item={g.item} count={g.copies.length} equipped={g.copies.some((c) => wornIds.has(c.id))} bound={g.copies.every((c) => c.bound)} onClick={() => setDetail(g.item.id)} />)}</div>}
      {detail !== null && <ItemSheet itemId={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
