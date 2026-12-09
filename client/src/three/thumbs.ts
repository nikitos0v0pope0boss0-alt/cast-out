/** Изображения предметов и аватары рендерятся тем же движком в один скрытый canvas и кэшируются. */
import { DEFAULT_CHARACTER, type Category, type Character, type ItemArt } from '../../../shared/domain.ts';
import { buildCharacter, garment, makeBody, type Worn } from './character.ts';
import { Stage } from './renderer.ts';

let stage: Stage | null = null;
const cache = new Map<string, string>();

function shared() {
  if (!stage) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    stage = new Stage(canvas, true);
  }
  return stage;
}

const YAW: Partial<Record<Category, number>> = { shoes: -1.05, head: -0.6, accessory: -0.45, face: -0.4, belt: -0.35 };

function snapshot(key: string, draw: (s: Stage) => void): string {
  let url = cache.get(key);
  if (url === undefined) {
    try { const s = shared(); draw(s); url = s.canvas.toDataURL('image/png'); }
    catch (e) { console.warn(e); url = ''; }
    cache.set(key, url);
  }
  return url;
}

export function itemImage(category: Category, art: ItemArt): string {
  return snapshot(`item:${category}:${JSON.stringify(art)}`, (s) => {
    const c: Character = DEFAULT_CHARACTER;
    s.setParts(garment(category, art, c, makeBody(c), {}));
    const { min, max } = s.bounds;
    const size = [0, 1, 2].map((i) => max[i]! - min[i]!);
    s.render(YAW[category] ?? -0.32, {
      center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      height: size[1]! * 1.22 + size[2]! * 0.25 + 0.015, width: Math.max(size[0]!, size[2]!) * 1.22, pitch: category === 'shoes' || category === 'belt' ? 0.38 : 0.1,
    });
  });
}

export function portrait(c: Character, worn: Worn): string {
  return snapshot(`face:${JSON.stringify([c, worn])}`, (s) => {
    const built = buildCharacter(c, worn);
    s.setParts(built.parts, built.scale);
    s.render(-0.28, { center: [0, 1.62 * built.scale[1], 0], height: 0.52, width: 0.5 });
  });
}
