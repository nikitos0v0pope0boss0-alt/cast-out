import { useEffect, useRef, useState } from 'react';
import type { Character } from '../../../shared/domain.ts';
import { buildCharacter, type Worn } from './character.ts';
import { Stage } from './renderer.ts';

/** Персонаж, которого можно вращать пальцем или мышью. */
export function CharacterView({ character, worn, focus = 'body' }: { character: Character; worn: Worn; focus?: 'body' | 'head' }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const motion = useRef({ yaw: -0.35, speed: 0, dragging: false, x: 0, touched: 0, dirty: true });
  const view = useRef({ focus, height: 1 });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = canvas.current!;
    try { stage.current = new Stage(el); } catch (e) { console.error(e); setFailed(true); return; }
    let frame = 0;
    const camera = { y: 0.93, h: 2.12, w: 0.9 };
    const resize = new ResizeObserver(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.max(1, Math.round(el.clientWidth * dpr)); el.height = Math.max(1, Math.round(el.clientHeight * dpr));
      motion.current.dirty = true;
    });
    resize.observe(el);
    const loop = (t: number) => {
      const m = motion.current, v = view.current;
      if (!m.dragging) { m.yaw += m.speed; m.speed *= 0.93; }
      const target = v.focus === 'head' ? { y: 1.63 * v.height, h: 0.66, w: 0.5 } : { y: 0.935 * v.height, h: 2.08, w: 0.82 };
      let moving = false;
      for (const k of ['y', 'h', 'w'] as const) { const d = target[k] - camera[k]; if (Math.abs(d) > 0.001) { camera[k] += d * 0.13; moving = true; } }
      const idle = !m.dragging && t - m.touched > 2500;
      if (m.dirty || moving || idle || m.dragging || Math.abs(m.speed) > 0.0004) {
        stage.current!.render(m.yaw + (idle ? Math.sin(t / 2400) * 0.09 : 0), { center: [0, camera.y, 0], height: camera.h, width: camera.w });
        m.dirty = false;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(frame); resize.disconnect(); stage.current?.dispose(); stage.current = null; };
  }, []);

  const key = JSON.stringify([character, worn]);
  useEffect(() => {
    if (!stage.current) return;
    const built = buildCharacter(character, worn);
    stage.current.setParts(built.parts, built.scale);
    view.current.height = built.scale[1];
    motion.current.dirty = true;
  }, [key]);
  view.current.focus = focus;

  const end = () => { motion.current.dragging = false; motion.current.touched = performance.now(); };
  return (
    <div className="character">
      <div className="character-floor" />
      <canvas
        ref={canvas} role="img" aria-label="Персонаж. Проведи, чтобы повернуть"
        onPointerDown={(e) => { const m = motion.current; m.dragging = true; m.x = e.clientX; m.speed = 0; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { const m = motion.current; if (!m.dragging) return; const d = (e.clientX - m.x) * 0.012; m.x = e.clientX; m.yaw += d; m.speed = d; }}
        onPointerUp={end} onPointerCancel={end}
      />
      {failed && <p className="empty">3D-просмотр недоступен на этом устройстве. Все остальные функции работают.</p>}
    </div>
  );
}
