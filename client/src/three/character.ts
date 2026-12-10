/** Сборка персонажа и одежды из процедурной геометрии. Базовый рост фигуры ≈ 1.8 единицы. */
import type { Category, Character, ItemArt, Pattern } from '../../../shared/domain.ts';
import { blob, circle, dome, loft, tube, type Mesh, type Ring, type V3 } from './geometry.ts';

export interface Part { mesh: Mesh; color: string; accent: string; pattern: Pattern }
export type Worn = Partial<Record<Category, ItemArt>>;

const part = (mesh: Mesh, color: string, pattern: Pattern = 'solid', accent = color): Part => ({ mesh, color, accent, pattern });

interface Body {
  torso: Ring[];
  leg: (side: 1 | -1) => Ring[];
  arm: (side: 1 | -1) => Ring[];
  shoulder: number; hip: number; thick: number;
}

export function makeBody(c: Character): Body {
  const bmi = c.weight / (c.height / 100) ** 2;
  const mass = Math.min(1.35, Math.max(0.86, 1 + (bmi - 22) * 0.022));
  const build = { slim: { w: 0.9, s: 0.95, a: 0.86 }, regular: { w: 1, s: 1, a: 1 }, athletic: { w: 0.97, s: 1.12, a: 1.18 }, plus: { w: 1.2, s: 1.04, a: 1.15 } }[c.build];
  const type = { masculine: { s: 1.08, h: 0.95, w: 1.03 }, feminine: { s: 0.9, h: 1.08, w: 0.88 }, neutral: { s: 1, h: 1, w: 0.96 } }[c.bodyType];
  const shoulder = 0.185 * type.s * build.s * Math.sqrt(mass);
  const hip = 0.158 * type.h * mass * Math.sqrt(build.w);
  const waist = 0.132 * type.w * mass * build.w;
  const thick = mass * build.a;
  const chest = (shoulder + waist) / 2 + 0.014;
  const bust = c.bodyType === 'feminine' ? 0.012 : 0;
  const torso: Ring[] = [
    { y: 0.875, rx: hip * 0.9, rz: 0.088 * mass },
    { y: 0.955, rx: hip, rz: 0.108 * mass },
    { y: 1.075, rx: waist, rz: 0.088 * mass * build.w },
    { y: 1.2, rx: (waist + chest) / 2, rz: 0.098 * mass },
    { y: 1.31, rx: chest, rz: 0.108 * mass + bust, z: bust },
    { y: 1.4, rx: shoulder, rz: 0.092 },
    { y: 1.455, rx: shoulder * 0.86, rz: 0.075 },
    { y: 1.5, rx: 0.058, rz: 0.055 },
  ];
  const leg = (s: 1 | -1): Ring[] => {
    const x = s * hip * 0.52;
    return ([[0.055, 0.032], [0.12, 0.034], [0.32, 0.054], [0.5, 0.047], [0.62, 0.062], [0.8, 0.076], [0.93, 0.081]] as const)
      .map(([y, r], i) => ({ y, rx: r * Math.sqrt(thick), rz: r * Math.sqrt(thick) * (i === 2 ? 1.08 : 1), x: x * (y < 0.5 ? 1.04 : 1) }));
  };
  const arm = (s: 1 | -1): Ring[] =>
    ([[0.865, 0.024, 0.092], [1.0, 0.033, 0.072], [1.13, 0.034, 0.056], [1.25, 0.043, 0.036], [1.37, 0.048, 0.014], [1.425, 0.042, -0.004], [1.452, 0.014, -0.025]] as const)
      .map(([y, r, off]) => ({ y, rx: r * Math.sqrt(thick), rz: r * Math.sqrt(thick), x: s * (shoulder + 0.012 + off) }));
  return { torso, leg, arm, shoulder, hip, thick };
}

/** Значение кольца на произвольной высоте (линейная интерполяция). */
export function ringAt(rings: Ring[], y: number): Required<Ring> {
  const full = (r: Ring): Required<Ring> => ({ x: 0, z: 0, ...r });
  if (y <= rings[0]!.y) return { ...full(rings[0]!), y };
  for (let i = 1; i < rings.length; i++) {
    const a = full(rings[i - 1]!), b = full(rings[i]!);
    if (y <= b.y) {
      const t = (y - a.y) / (b.y - a.y || 1), mix = (p: number, q: number) => p + (q - p) * t;
      return { y, rx: mix(a.rx, b.rx), rz: mix(a.rz, b.rz), x: mix(a.x, b.x), z: mix(a.z, b.z) };
    }
  }
  return { ...full(rings[rings.length - 1]!), y };
}

/** Участок поверхности тела с отступом наружу. */
function shell(rings: Ring[], from: number, to: number, grow: number | ((y: number) => number), steps = 14): Ring[] {
  const ys = new Set([from, to, ...rings.map((r) => r.y).filter((y) => y > from && y < to)]);
  for (let i = 1; i < steps; i++) ys.add(from + ((to - from) * i) / steps);
  return [...ys].sort((a, b) => a - b).map((y) => {
    const r = ringAt(rings, y), g = typeof grow === 'function' ? grow(y) : grow;
    return { y, rx: r.rx + g, rz: r.rz + g, x: r.x, z: r.z };
  });
}

const HEAD_Y = 1.67;

/** Стиль чиби: голова и всё, что на ней (волосы, лицо, головные уборы), крупнее относительно тела. */
export const CHIBI_HEAD = 1.5;
const NECK: V3 = [0, 1.5, 0];
function scaleMesh(m: Mesh, k: number, c: V3): Mesh {
  const pos = m.pos.map((v, i) => c[i % 3] + (v - c[i % 3]) * k);
  return { pos, idx: m.idx };
}
/** Пропорции чиби: тело ниже по высоте, голова сидит на короткой шее. */
export const CHIBI_BODY = 0.72;
const NECK_NEW = 1.5 * CHIBI_BODY;
const mapMesh = (m: Mesh, f: (x: number, y: number, z: number) => [number, number, number]): Mesh => {
  const pos: number[] = [];
  for (let i = 0; i < m.pos.length; i += 3) pos.push(...f(m.pos[i]!, m.pos[i + 1]!, m.pos[i + 2]!));
  return { pos, idx: m.idx };
};
const headMap = (x: number, y: number, z: number): [number, number, number] => [x * CHIBI_HEAD, NECK_NEW + (y - 1.5) * CHIBI_HEAD, z * CHIBI_HEAD];
const bodyMap = (x: number, y: number, z: number): [number, number, number] => [x, y * CHIBI_BODY, z];
const headParts = (ps: Part[]): Part[] => ps.map((p) => ({ ...p, mesh: mapMesh(p.mesh, headMap) }));
const bodyParts = (ps: Part[]): Part[] => ps.map((p) => ({ ...p, mesh: mapMesh(p.mesh, bodyMap) }));

function head(c: Character): Part[] {
  const jaw = [[1, 1], [0.82, 0.96], [1.14, 1.04], [1.1, 1]][c.face]!;
  const skin = c.skin;
  const rings: Ring[] = [
    { y: 1.548, rx: 0.026 * jaw[0]!, rz: 0.03, z: 0.045 }, { y: 1.562, rx: 0.054 * jaw[0]!, rz: 0.063, z: 0.024 },
    { y: 1.595, rx: 0.084 * jaw[0]!, rz: 0.09, z: 0.009 }, { y: 1.645, rx: 0.1 * jaw[1]!, rz: 0.104 },
    { y: 1.7, rx: 0.103, rz: 0.11 }, { y: 1.75, rx: 0.09, rz: 0.097 }, { y: 1.782, rx: 0.06, rz: 0.067 }, { y: 1.797, rx: 0.012, rz: 0.015 },
  ];
  const eye = [[0.0125, 0.0085], [0.015, 0.0055], [0.012, 0.012], [0.014, 0.0065]][c.face]!;
  const brow = c.face === 3 ? 0.008 : c.face === 1 ? 0.004 : 0;
  const out = [
    part(loft(rings), skin),
    part(loft(shell([{ y: 1.46, rx: 0.047, rz: 0.047 }, { y: 1.59, rx: 0.045, rz: 0.045 }], 1.46, 1.59, 0, 2)), skin),
    part(blob([0, 1.636, 0.105], [0.012, 0.022, 0.014]), skin),
    part(blob([0, 1.598, c.face === 2 ? 0.096 : 0.0975], [c.face === 0 ? 0.023 : 0.027, c.face === 2 ? 0.0075 : 0.005, 0.006]), '#8e4a48'),
  ];
  for (const s of [-1, 1]) {
    out.push(part(blob([s * 0.037, 1.666, 0.099], [eye[0]!, eye[1]!, 0.007]), '#f4f1ec'));
    out.push(part(blob([s * 0.037, 1.666, 0.105], [0.0058, Math.min(eye[1]!, 0.0062), 0.004]), '#1b1512'));
    out.push(part(tube([[s * 0.018, 1.689 - brow, 0.108], [s * 0.038, 1.694, 0.106], [s * 0.057, 1.689 + brow, 0.096]], 0.0032), c.hairColor === '#e9e4da' ? '#a8a29a' : c.hairColor));
    out.push(part(blob([s * 0.103, 1.652, -0.002], [0.012, 0.026, 0.017]), skin));
  }
  return out;
}

const hairline = (front: number, side: number, back: number) => (az: number) => {
  const f = Math.cos(az);
  return f > 0 ? side + (front - side) * f ** 1.5 : side + (back - side) * (-f) ** 1.2;
};

function hair(c: Character, hat: boolean): Part[] {
  const col = c.hairColor;
  const cap = (grow: number, low = hairline(0.62, 0.16, -0.5)) => part(dome([0, 1.675, -0.002], [0.106 + grow, 0.126 + grow, 0.114 + grow], low), col);
  const back = (bottom: number) => part(loft([
    { y: bottom, rx: 0.105, rz: 0.062, z: -0.075 }, { y: bottom + 0.1, rx: 0.125, rz: 0.085, z: -0.045 },
    { y: 1.62, rx: 0.12, rz: 0.115, z: -0.012 }, { y: 1.72, rx: 0.114, rz: 0.12 },
  ], { arc: [Math.PI * 0.52, Math.PI * 1.48] }), col);
  switch (c.hair) {
    case 0: return [cap(0.0015, hairline(0.66, 0.25, -0.4))];
    case 1: return hat ? [cap(0.002)] : [cap(0.008), part(blob([0, 1.775, 0.045], [0.068, 0.028, 0.058]), col)];
    case 2: return hat ? [cap(0.004)] : [cap(0.009), part(blob([-0.025, 1.775, 0.04], [0.085, 0.035, 0.074]), col), part(blob([0.062, 1.752, 0.052], [0.036, 0.026, 0.05]), col)];
    case 3: {
      const curls: Part[] = [cap(0.006)];
      for (let i = 0; i < 70; i++) {
        const az = i * 2.399963, el = Math.asin(0.15 + 0.85 * ((i + 0.5) / 70));
        if (Math.cos(az) > 0.2 && el < 0.8) continue;
        if (hat && el > 0.35) continue;
        curls.push(part(blob([0.115 * Math.cos(el) * Math.sin(az), 1.682 + 0.132 * Math.sin(el), 0.12 * Math.cos(el) * Math.cos(az)], [0.025, 0.025, 0.025], 1, 8), col));
      }
      return curls;
    }
    case 4: return [cap(hat ? 0.003 : 0.011, hairline(0.6, -0.02, -0.55)), back(1.39)];
    case 5: return hat ? [cap(0.003)] : [cap(0.006), part(blob([0, 1.8, -0.075], [0.052, 0.047, 0.052]), col)];
    case 6: return [cap(hat ? 0.002 : 0.007), part(blob([0, 1.71, -0.118], [0.026, 0.026, 0.026]), '#222228'),
      part(loft([{ y: 1.44, rx: 0.008, rz: 0.008, z: -0.15 }, { y: 1.53, rx: 0.034, rz: 0.028, z: -0.165 }, { y: 1.64, rx: 0.044, rz: 0.036, z: -0.158 }, { y: 1.72, rx: 0.022, rz: 0.022, z: -0.122 }], { caps: true }), col)];
    default: return [cap(0.001, hairline(0.62, 0.2, -0.4)), ...(hat ? [] : Array.from({ length: 11 }, (_, i) => {
      const t = -0.8 + (i / 10) * 2.9;
      return part(blob([0, 1.678 + 0.138 * Math.cos(t * 0.95), -0.118 * Math.sin(t * 0.95)], [0.017, 0.04, 0.024], 0.8, 8), col);
    }))];
  }
}

function skinBody(c: Character, b: Body): Part[] {
  const out: Part[] = [part(loft(b.torso, { caps: true }), c.skin)];
  for (const s of [-1, 1] as const) {
    out.push(part(loft(b.leg(s), { caps: true }), c.skin));
    out.push(part(loft(b.arm(s), { caps: true }), c.skin));
    const wrist = ringAt(b.arm(s), 0.865);
    out.push(part(blob([wrist.x + s * 0.007, 0.818, 0.004], [0.021, 0.052, 0.03]), c.skin));
  }
  return out;
}

const bareFeet = (c: Character, b: Body) => ([-1, 1] as const).map((s) => part(blob([ringAt(b.leg(s), 0.06).x, 0.032, 0.035], [0.042, 0.033, 0.095]), c.skin));

/** Базовое бельё есть всегда. */
function basics(c: Character, b: Body): Part[] {
  const out = [part(loft(shell(b.torso, 0.875, 1.01, 0.003)), '#2a2a31')];
  for (const s of [-1, 1] as const) out.push(part(loft(shell(b.leg(s), 0.8, 0.9, 0.003, 3)), '#2a2a31'));
  if (c.bodyType !== 'masculine') out.push(part(loft(shell(b.torso, 1.25, 1.37, 0.005)), '#2a2a31'));
  return out;
}

const SLEEVE_TOP = 1.452;

export function garment(category: Category, art: ItemArt, c: Character, b: Body, worn: Worn): Part[] {
  const make = (mesh: Mesh) => part(mesh, art.color, art.pattern, art.accent);
  const trim = (mesh: Mesh) => part(mesh, art.accent, art.pattern === 'metal' ? 'metal' : 'solid');
  const sides = [-1, 1] as const;
  const sleeves = (bottom: number, grow: number | ((y: number) => number)) => sides.map((s) => make(loft(shell(b.arm(s), bottom, SLEEVE_TOP, grow))));
  const cuffs = (y: number, grow: number) => sides.map((s) => trim(loft(shell(b.arm(s), y, y + 0.028, grow, 1))));
  const outerGrow = worn.outer ? { hoodie: 0.027, puffer: 0.045, jacket: 0.026, coat: 0.03 }[worn.outer.model] ?? 0 : 0;
  const topGrow = worn.top ? 0.015 : 0;
  const front = (y: number) => ringAt(b.torso, y).rz + (ringAt(b.torso, y).z) + Math.max(outerGrow, topGrow);

  switch (category) {
    case 'top': {
      const neck = (g: number, y: number) => trim(tube(circle([0, y, 0], 0.064 + g, 0, 0.06 + g).map((p) => p), 0.007, { closed: true }));
      if (art.model === 'tank') return [make(loft(shell(b.torso, 1.1, 1.42, 0.011))), ...sides.map((s) => make(tube([[s * 0.075, 1.41, 0.094], [s * 0.08, 1.478, 0.035], [s * 0.08, 1.478, -0.035], [s * 0.075, 1.41, -0.094]], 0.009)))];
      const g = art.model === 'sweater' ? 0.021 : 0.014;
      const out = [make(loft(shell(b.torso, 0.975, 1.492, g))), neck(0.004, 1.49)];
      if (art.model === 'tee') out.push(...sleeves(1.25, 0.015), ...cuffs(1.25, 0.017));
      else out.push(...sleeves(0.885, g - 0.004), ...cuffs(0.885, g), trim(loft(shell(b.torso, 0.975, 1.005, g + 0.004, 1))));
      return out;
    }
    case 'outer': {
      if (art.model === 'hoodie') {
        return [
          make(loft(shell(b.torso, 0.92, 1.495, 0.028))), ...sleeves(0.89, 0.024), ...cuffs(0.89, 0.027),
          trim(loft(shell(b.torso, 0.92, 0.955, 0.032, 1))),
          make(blob([0, 1.45, -0.105], [0.125, 0.105, 0.062], 0.9)),
          make(tube(circle([0, 1.497, -0.006], 0.082, 0, 0.079), 0.02, { closed: true })),
          make(blob([0, 1.07, front(1.07) + 0.002], [0.095, 0.058, 0.012], 0.5)),
          ...sides.map((s) => trim(tube([[s * 0.028, 1.47, 0.095], [s * 0.032, 1.38, front(1.38) + 0.01], [s * 0.033, 1.28, front(1.28) + 0.012]], 0.0045))),
        ];
      }
      if (art.model === 'puffer') {
        const quilt = (base: number, n: number) => (y: number) => base + 0.017 * Math.abs(Math.sin(y * n));
        return [
          make(loft(shell(b.torso, 0.93, 1.49, quilt(0.032, 36), 36))), ...sides.map((s) => make(loft(shell(b.arm(s), 0.89, SLEEVE_TOP, quilt(0.022, 38), 36)))),
          ...cuffs(0.885, 0.027), make(loft([{ y: 1.47, rx: 0.092, rz: 0.088 }, { y: 1.55, rx: 0.074, rz: 0.072 }])),
          trim(tube([[0, 0.94, front(0.94) - 0.002], [0, 1.08, front(1.08) + 0.004], [0, 1.2, front(1.2) + 0.005], [0, 1.31, front(1.31) + 0.003], [0, 1.43, 0.14]], 0.0055)),
        ];
      }
      const long = art.model === 'coat', g = long ? 0.031 : 0.027;
      const body: Ring[] = long
        ? [{ y: 0.52, rx: b.hip + 0.075, rz: 0.15 }, { y: 0.75, rx: b.hip + 0.052, rz: 0.138 }, ...shell(b.torso, 0.93, 1.492, g)]
        : shell(b.torso, 0.965, 1.492, g);
      const gap = 0.3;
      const out = [make(loft(body, { arc: [gap, Math.PI * 2 - gap], segments: 34 })), ...sleeves(0.89, g - 0.006), ...cuffs(0.89, g - 0.002)];
      for (const s of sides) {
        const edge = body.map((r) => [(r.x ?? 0) + Math.sin(s * gap) * r.rx, r.y, (r.z ?? 0) + Math.cos(gap) * r.rz] as V3);
        out.push(trim(tube(edge, 0.0065)));
        out.push(trim(tube([[s * 0.03, 1.36, front(1.36) + 0.016], [s * 0.1, 1.45, 0.098], [s * 0.065, 1.515, 0.04]], 0.015)));
      }
      if (!long) out.push(trim(loft(shell(b.torso, 0.965, 0.995, g + 0.004, 1), { arc: [gap, Math.PI * 2 - gap] })));
      return out;
    }
    case 'legs': {
      const waistband = trim(loft(shell(b.torso, 1.035, 1.065, 0.017, 1)));
      if (art.model === 'skirt') return [make(loft([{ y: 0.64, rx: b.hip + 0.09, rz: 0.17 }, { y: 0.82, rx: b.hip + 0.045, rz: 0.135 }, ...shell(b.torso, 0.93, 1.06, 0.014)])), waistband];
      const bottom = art.model === 'shorts' ? 0.54 : art.model === 'wide' ? 0.045 : 0.1;
      const grow = (y: number) => art.model === 'wide' ? 0.017 + Math.max(0, 0.75 - y) * 0.072 : art.model === 'cargo' ? 0.021 + (y < 0.35 ? 0.01 : 0) : art.model === 'shorts' ? 0.019 : 0.011;
      const out = [make(loft(shell(b.torso, 0.86, 1.055, 0.013))), waistband];
      for (const s of sides) {
        out.push(make(loft(shell(b.leg(s), bottom, 0.925, grow, 22))));
        const hem = shell(b.leg(s), bottom, bottom + 0.022, (y) => grow(y) + 0.003, 1);
        out.push(art.model === 'cargo' || art.model === 'shorts' ? trim(loft(hem)) : make(loft(hem)));
        if (art.model === 'cargo') {
          const k = ringAt(b.leg(s), 0.62);
          out.push(make(blob([k.x + s * (k.rx + 0.022), 0.62, 0], [0.019, 0.075, 0.052], 0.35)), trim(blob([k.x + s * (k.rx + 0.032), 0.668, 0], [0.013, 0.013, 0.055], 0.35)));
        }
      }
      return out;
    }
    case 'shoes': {
      const chunky = art.model === 'chunky', boots = art.model === 'boots';
      return sides.flatMap((s) => {
        const x = ringAt(b.leg(s), 0.06).x, sole = chunky ? 0.03 : 0.018;
        const out = [
          trim(blob([x, sole, 0.036], [chunky ? 0.073 : 0.059, sole, chunky ? 0.142 : 0.12], 0.45)),
          make(blob([x, sole * 2 + 0.026, 0.037], [chunky ? 0.063 : 0.053, 0.042, chunky ? 0.12 : 0.106], 0.75)),
          make(loft(shell(b.leg(s), 0.05, boots ? 0.27 : sole * 2 + 0.082, 0.017, 4))),
        ];
        if (boots) out.push(trim(loft(shell(b.leg(s), 0.245, 0.272, 0.022, 1))), trim(loft(shell(b.leg(s), 0.13, 0.145, 0.021, 1))));
        else out.push(trim(tube([[x - 0.026, sole * 2 + 0.067, 0.045], [x, sole * 2 + 0.072, 0.075], [x + 0.026, sole * 2 + 0.067, 0.045]], 0.0055)),
          trim(tube([[x - 0.03, sole * 2 + 0.056, 0.082], [x, sole * 2 + 0.061, 0.108], [x + 0.03, sole * 2 + 0.056, 0.082]], 0.0055)));
        return out;
      });
    }
    case 'head': {
      if (art.model === 'beanie') return [make(dome([0, 1.69, -0.006], [0.121, 0.148, 0.13], hairline(0.34, 0.08, -0.22))), trim(tube(circle([0, 0, 0], 1, 0, 1, 40).map((_, i) => {
        const az = (i / 40) * Math.PI * 2, el = hairline(0.36, 0.1, -0.2)(az);
        return [0.123 * Math.cos(el) * Math.sin(az), 1.69 + 0.15 * Math.sin(el), -0.006 + 0.132 * Math.cos(el) * Math.cos(az)] as V3;
      }), 0.011, { closed: true }))];
      if (art.model === 'bucket') return [make(loft([{ y: 1.735, rx: 0.118, rz: 0.126 }, { y: 1.815, rx: 0.098, rz: 0.106 }, { y: 1.83, rx: 0.07, rz: 0.078 }], { caps: true })),
        make(loft([{ y: 1.7, rx: 0.172, rz: 0.18 }, { y: 1.742, rx: 0.117, rz: 0.125 }])), trim(loft([{ y: 1.742, rx: 0.12, rz: 0.128 }, { y: 1.76, rx: 0.115, rz: 0.123 }]))];
      return [make(dome([0, 1.7, -0.004], [0.117, 0.128, 0.126], hairline(0.3, 0.12, -0.08))), make(blob([0, 1.738, 0.142], [0.086, 0.0085, 0.078], 0.8)), trim(blob([0, 1.832, -0.004], [0.014, 0.008, 0.014])), trim(blob([0, 1.772, 0.114], [0.032, 0.016, 0.008], 0.6))];
    }
    case 'face': {
      const temples = sides.map((s) => trim(tube([[s * 0.068, 1.671, 0.111], [s * 0.109, 1.673, 0.068], [s * 0.113, 1.664, -0.005]], 0.0033)));
      if (art.model === 'glasses') return [...sides.map((s) => make(tube(circle([s * 0.039, 1.667, 0.119], 0.029, 0.02, 0), 0.0038, { closed: true }))), make(tube([[-0.011, 1.672, 0.12], [0, 1.677, 0.123], [0.011, 1.672, 0.12]], 0.0032)), ...temples];
      if (art.model === 'shades') return [...sides.map((s) => make(blob([s * 0.039, 1.666, 0.115], [0.034, 0.019, 0.008], 0.55))), trim(tube([[-0.07, 1.682, 0.113], [0, 1.686, 0.128], [0.07, 1.682, 0.113]], 0.0036)), ...temples];
      if (art.model === 'visor') return [make(loft([{ y: 1.646, rx: 0.114, rz: 0.126 }, { y: 1.69, rx: 0.117, rz: 0.129 }], { arc: [-1.25, 1.25] })), ...[1.646, 1.691].map((y) => trim(tube(Array.from({ length: 17 }, (_, i) => { const a = -1.25 + (2.5 * i) / 16; return [Math.sin(a) * 0.117, y, Math.cos(a) * 0.129] as V3; }), 0.0035)))];
      return [make(loft([{ y: 1.552, rx: 0.062, rz: 0.083, z: 0.025 }, { y: 1.59, rx: 0.092, rz: 0.104, z: 0.01 }, { y: 1.645, rx: 0.108, rz: 0.122 }], { arc: [-1.5, 1.5] })), ...sides.map((s) => trim(tube([[s * 0.106, 1.637, 0.012], [s * 0.112, 1.655, -0.008]], 0.004)))];
    }
    case 'jewelry': {
      if (art.model === 'earrings') return sides.map((s) => make(tube(circle([s * 0.116, 1.603, 0.002], 0, 0.021, 0.021), 0.0042, { closed: true })));
      const low = art.model === 'pendant' ? 1.27 : 1.33;
      const path: V3[] = Array.from({ length: 36 }, (_, i) => {
        const a = (i / 36) * Math.PI * 2, f = (Math.cos(a) + 1) / 2, y = 1.505 - (1.505 - low) * f ** 3;
        const z = Math.cos(a) >= 0 ? Math.max(Math.cos(a) * 0.072, front(y) * f ** 1.5 + 0.012) : Math.cos(a) * (0.066 + outerGrow);
        return [Math.sin(a) * (0.072 + outerGrow * 0.6), y, z];
      });
      const out = [make(tube(path, art.model === 'pendant' ? 0.005 : 0.0085, { closed: true }))];
      if (art.model === 'pendant') out.push(trim(blob([0, low - 0.045, front(low - 0.045) + 0.018], [0.011, 0.046, 0.008], 0.3)), trim(blob([0, low - 0.033, front(low - 0.033) + 0.019], [0.03, 0.011, 0.008], 0.3)));
      return out;
    }
    case 'underwear': {
      if (art.model === 'briefs') {
        const out = [make(loft(shell(b.torso, 0.875, 1.045, 0.007))), trim(loft(shell(b.torso, 1.02, 1.047, 0.0095, 1)))];
        for (const s of sides) out.push(make(loft(shell(b.leg(s), 0.74, 0.915, 0.007, 5))));
        return out;
      }
      const top = art.model === 'highsocks' ? 0.47 : 0.23;
      return sides.flatMap((s) => [make(loft(shell(b.leg(s), 0.05, top, 0.007))), trim(loft(shell(b.leg(s), top - 0.032, top - 0.012, 0.0095, 1))),
        make(blob([ringAt(b.leg(s), 0.06).x, 0.033, 0.036], [0.045, 0.034, 0.098]))]);
    }
    case 'belt': {
      const g = 0.022;
      const out = [make(loft(shell(b.torso, 1.025, 1.066, g, 2))), part(blob([0, 1.046, ringAt(b.torso, 1.046).rz + g + 0.004], [0.034, 0.025, 0.008], 0.35), '#d9dde5', 'metal', '#ffffff')];
      if (art.model === 'studded') {
        const r = ringAt(b.torso, 1.046);
        for (let i = 1; i < 18; i++) { const a = (i / 18) * Math.PI * 2; out.push(part(blob([Math.sin(a) * (r.rx + g + 0.002), 1.046, Math.cos(a) * (r.rz + g + 0.002)], [0.009, 0.009, 0.009], 1, 6), art.accent, 'metal', '#ffffff')); }
      }
      return out;
    }
    case 'accessory': {
      const grow = Math.max(outerGrow, topGrow);
      if (art.model === 'bag') return [make(blob([b.hip + grow + 0.045, 0.99, 0.045], [0.052, 0.082, 0.098], 0.45)), trim(blob([b.hip + grow + 0.096, 0.99, 0.045], [0.006, 0.02, 0.066], 0.4)),
        trim(tube([[-b.shoulder * 0.55, 1.482 + grow * 0.5, 0], [-0.06, 1.38, front(1.38) + 0.014], [0.07, 1.2, front(1.2) + 0.016], [b.hip + grow + 0.025, 1.065, 0.075]], 0.0095)),
        trim(tube([[-b.shoulder * 0.55, 1.482 + grow * 0.5, 0], [-0.05, 1.37, -front(1.37) - 0.014], [0.08, 1.19, -front(1.19) - 0.012], [b.hip + grow + 0.025, 1.065, 0.01]], 0.0095))];
      if (art.model === 'backpack') return [make(blob([0, 1.24, -(ringAt(b.torso, 1.24).rz + grow + 0.07)], [0.145, 0.19, 0.075], 0.5)), trim(blob([0, 1.17, -(ringAt(b.torso, 1.2).rz + grow + 0.145)], [0.1, 0.075, 0.018], 0.45)),
        ...sides.map((s) => trim(tube([[s * 0.09, 1.38, -front(1.38) - 0.02], [s * 0.105, 1.495 + grow * 0.5, -0.01], [s * 0.108, 1.39, front(1.39) + 0.012], [s * 0.13, 1.24, front(1.24) + 0.008], [s * 0.13, 1.13, -0.07]], 0.011)))];
      if (art.model === 'headphones') return [trim(tube(Array.from({ length: 19 }, (_, i) => { const a = -Math.PI / 2 + (Math.PI * i) / 18; return [Math.sin(a) * 0.137, 1.665 + Math.cos(a) * 0.175, -0.008] as V3; }), 0.012)),
        ...sides.flatMap((s) => [make(blob([s * 0.134, 1.652, -0.004], [0.032, 0.054, 0.043], 0.75)), trim(blob([s * 0.164, 1.652, -0.004], [0.008, 0.028, 0.022]))])];
      if (art.model === 'watch') {
        const w = ringAt(b.arm(1), 0.895), extra = worn.outer || worn.top?.model === 'longsleeve' || worn.top?.model === 'sweater' ? 0.027 : 0.005;
        return [trim(loft(shell(b.arm(1), 0.882, 0.912, extra, 1))), make(blob([w.x + w.rx + extra + 0.006, 0.897, 0], [0.01, 0.029, 0.027], 0.45))];
      }
      return [make(tube(circle([0, 1.495, 0], 0.088 + outerGrow * 0.5, 0, 0.083 + outerGrow * 0.5), 0.031, { closed: true })),
        make(blob([0.055, 1.31, front(1.34) + 0.032], [0.044, 0.175, 0.015], 0.35)), trim(blob([0.055, 1.14, front(1.15) + 0.034], [0.045, 0.014, 0.017], 0.35))];
    }
  }
}

/** Порядок слоёв: бельё → низ → верх → верхняя одежда → аксессуары. */
const ORDER: Category[] = ['underwear', 'legs', 'shoes', 'top', 'belt', 'outer', 'jewelry', 'face', 'head', 'accessory'];

export function buildCharacter(c: Character, worn: Worn): { parts: Part[]; scale: V3 } {
  const b = makeBody(c);
  const parts = [...bodyParts([...skinBody(c, b), ...basics(c, b)]), ...headParts([...head(c), ...hair(c, !!worn.head)])];
  if (!worn.shoes && worn.underwear?.model !== 'socks' && worn.underwear?.model !== 'highsocks') parts.push(...bodyParts(bareFeet(c, b)));
  for (const cat of ORDER) {
    const art = worn[cat];
    if (art) {
      const g = garment(cat, art, c, b, worn);
      parts.push(...(cat === 'head' || cat === 'face' ? headParts(g) : bodyParts(g)));
    }
  }
  const h = c.height / 176;
  const w = 1 + (h - 1) * 0.45;
  return { parts, scale: [w, h, w] };
}
