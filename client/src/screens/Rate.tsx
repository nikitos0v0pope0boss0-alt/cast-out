import { useCallback, useEffect, useRef, useState } from 'react';
import { haptic, request } from '../api.ts';
import { useStore } from '../store.tsx';
import { lave } from '../format.ts';

interface RateableOutfit { id: number; nickname: string; name: string; ratings: number; value: number; items: string; rated: boolean }

/** Оценки: по одному чужому образу за раз. Вправо — хорошо, влево — плохо (свайп добавим отдельно). */
export function Rate() {
  const { act, busy, toast, refresh } = useStore();
  const [list, setList] = useState<RateableOutfit[]>([]);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(() => request<RateableOutfit[]>('GET', '/api/outfit-ratings').then((r) => { setList(r.filter((o) => !o.rated)); setLoaded(true); }).catch(() => setLoaded(true)), []);
  useEffect(() => { void load(); }, [load]);

  const current = list[0];
  const vote = async (good: boolean) => {
    if (!current || busy) return;
    if (good) {
      const res = await act<{ ok: boolean; earned: number }>('POST', `/api/outfit-ratings/${current.id}`);
      if (res) { haptic('success'); toast(`+${lave(res.earned)} LAVE`); }
    } else {
      haptic('light');
    }
    setList((l) => l.slice(1));
    void refresh();
  };

  // Свайп: вправо — плохо, влево — хорошо (как в спецификации). Кнопки дублируют жесты.
  const drag = useRef<{ x: number; id: number } | null>(null);
  const [dx, setDx] = useState(0);
  const onDown = (e: React.PointerEvent) => { drag.current = { x: e.clientX, id: e.pointerId }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); };
  const onMove = (e: React.PointerEvent) => { if (drag.current) setDx(e.clientX - drag.current.x); };
  const onUp = () => {
    const d = dx; drag.current = null; setDx(0);
    if (d > 90) void vote(false); else if (d < -90) void vote(true);
  };

  if (!loaded) return <div className="page"><p className="empty">Загружаем образы…</p></div>;
  if (!current) return <div className="page"><h1>Оценки</h1><p className="empty">Образы закончились. Загляни позже.</p></div>;
  return (
    <div className="page rate">
      <h1>Оценки</h1>
      <article className="rate-card" style={{ transform: `translateX(${dx}px) rotate(${dx / 30}deg)` }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} data-test="rate-card">
        <small>{current.nickname}</small>
        <b>{current.name}</b>
        <p>{current.items || 'Пустой образ'}</p>
        <small>Оценок: {current.ratings} · Стоимость: {lave(current.value)} LAVE</small>
      </article>
      <div className="rate-actions">
        <button type="button" className="btn wide" disabled={busy} onClick={() => vote(false)}>Плохо</button>
        <button type="button" className="btn primary wide" disabled={busy} onClick={() => vote(true)}>Хорошо</button>
      </div>
    </div>
  );
}
