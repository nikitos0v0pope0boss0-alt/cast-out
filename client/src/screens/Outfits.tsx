import { useState } from 'react';
import { CATEGORIES, CATEGORY_LABELS, DEFAULT_CHARACTER, type Category, type Slots } from '../../../shared/domain.ts';
import { Icon, ItemImage, Sheet, SlotPicker, rarityVar } from '../components/ui.tsx';
import { lave, rate } from '../format.ts';
import { useStore } from '../store.tsx';
import { CharacterView } from '../three/CharacterView.tsx';

function NameSheet({ title, initial, onSave, onClose }: { title: string; initial: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(initial);
  return (
    <Sheet title={title} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave(name.trim()); }}>
        <label className="field"><span>Название образа</span><input autoFocus value={name} maxLength={32} onChange={(e) => setName(e.target.value)} /></label>
        <button type="submit" className="btn primary wide" disabled={!name.trim()}>Сохранить</button>
      </form>
    </Sheet>
  );
}

export function Outfits() {
  const { state, items, owned, catalog, worn, act, busy, toast } = useStore();
  const [chosen, setChosen] = useState<number | null>(state.activeOutfitId);
  const [slot, setSlot] = useState<Category | null>(null);
  const [naming, setNaming] = useState<'new' | 'copy' | 'rename' | null>(null);
  const outfit = state.outfits.find((o) => o.id === chosen) ?? state.outfits.find((o) => o.id === state.activeOutfitId) ?? state.outfits[0];
  if (!outfit) return null;
  const active = outfit.id === state.activeOutfitId;
  const full = state.outfits.length >= catalog.maxOutfits;

  const save = async (name: string) => {
    const mode = naming; setNaming(null);
    if (mode === 'rename') await act('PATCH', `/api/outfits/${outfit.id}`, { name });
    else {
      const made = await act<{ id: number }>('POST', '/api/outfits', { name, slots: mode === 'copy' ? outfit.slots : {} });
      if (made) { setChosen(made.id); toast('Образ сохранён'); }
    }
  };
  const setItem = async (category: Category, id: number | null) => {
    const slots: Slots = { ...outfit.slots };
    if (id === null) delete slots[category]; else slots[category] = id;
    if (await act('PATCH', `/api/outfits/${outfit.id}`, { slots })) setSlot(null);
  };

  return (
    <div className="page">
      <h1>Аутфиты</h1>
      <div className="outfit-list">
        {state.outfits.map((o) => <button type="button" key={o.id} className={o.id === outfit.id ? 'outfit-tab active' : 'outfit-tab'} onClick={() => setChosen(o.id)}>
          <b>{o.name}</b><small>+{rate(o.income)}/с</small>{o.id === state.activeOutfitId && <span className="dot" aria-label="активный" />}
        </button>)}
        <button type="button" className="outfit-tab add" disabled={full} onClick={() => setNaming('new')}><Icon name="plus" /><small>{full ? 'Лимит' : 'Новый'}</small></button>
      </div>
      <div className="outfit-stage">
        <CharacterView character={state.character ?? DEFAULT_CHARACTER} worn={worn(outfit.slots)} />
        <div className="outfit-stats"><small>Доход образа</small><strong>+{rate(outfit.income)}</strong><span>LAVE/сек</span><small>Стоимость</small><b>{lave(outfit.value)}</b></div>
      </div>
      <div className="actions">
        <button type="button" className="btn primary" data-test="activate" disabled={busy || active} onClick={async () => { if (await act('POST', `/api/outfits/${outfit.id}/activate`)) toast('Образ активен'); }}>{active ? '✓ Активный' : 'Сделать активным'}</button>
        <button type="button" className="btn" onClick={() => setNaming('rename')}>Название</button>
        <button type="button" className="btn" disabled={full} onClick={() => setNaming('copy')}>Копия</button>
        <button type="button" className="btn ghost" disabled={busy || active} title={active ? 'Активный образ удалить нельзя' : ''}
          onClick={async () => { if (window.confirm(`Удалить образ «${outfit.name}»?`) && await act('DELETE', `/api/outfits/${outfit.id}`)) setChosen(state.activeOutfitId); }}>Удалить</button>
      </div>
      <div className="slots">
        {CATEGORIES.map((c) => {
          const id = outfit.slots[c];
          const item = id === undefined ? undefined : items.get(owned.get(id)?.itemId ?? -1);
          return <button type="button" key={c} className={item ? 'slot filled' : 'slot'} style={item && rarityVar(catalog.rarities[item.rarity].color)} onClick={() => setSlot(c)}>
            <span className="slot-art">{item ? <ItemImage item={item} /> : <Icon name={c} />}</span>
            <span><small>{CATEGORY_LABELS[c]}</small><b>{item?.name ?? 'Пусто'}</b></span>
            <em>{item ? `+${rate(item.income)}` : '+'}</em>
          </button>;
        })}
      </div>
      {slot && <SlotPicker category={slot} current={outfit.slots[slot]} onClose={() => setSlot(null)} onPick={(id) => setItem(slot, id)} />}
      {naming && <NameSheet title={naming === 'rename' ? 'Переименовать' : naming === 'copy' ? 'Копия образа' : 'Новый образ'}
        initial={naming === 'rename' ? outfit.name : naming === 'copy' ? `${outfit.name} 2` : `Образ ${state.outfits.length + 1}`} onSave={save} onClose={() => setNaming(null)} />}
    </div>
  );
}
