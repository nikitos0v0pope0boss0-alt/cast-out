/** Процедурная геометрия: из этих примитивов собираются персонаж и одежда. */
export type V3 = [number, number, number];
export interface Mesh { pos: number[]; idx: number[] }

const TAU = Math.PI * 2;

function grid(rows: number, cols: number, point: (r: number, c: number) => V3, closed: boolean): Mesh {
  const pos: number[] = [], idx: number[] = [];
  const stride = closed ? cols : cols + 1;
  for (let r = 0; r <= rows; r++) for (let c = 0; c < stride; c++) pos.push(...point(r, c));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c, b = r * stride + ((c + 1) % stride), d = a + stride, e = b + stride;
      idx.push(a, b, d, b, e, d);
    }
  }
  return { pos, idx };
}

/** Кольцо: высота, радиусы по X и Z, смещение центра. */
export interface Ring { y: number; rx: number; rz: number; x?: number; z?: number }

/**
 * Поверхность по кольцам (снизу вверх). Угол 0 смотрит вперёд (+Z).
 * arc = [от, до] строит только часть окружности (распахнутые куртки, визоры, пряди).
 */
export function loft(rings: Ring[], opts: { segments?: number; arc?: [number, number]; caps?: boolean } = {}): Mesh {
  const sorted = [...rings].sort((a, b) => a.y - b.y);
  const seg = opts.segments ?? 28;
  const [from, to] = opts.arc ?? [0, TAU];
  const closed = !opts.arc;
  const mesh = grid(sorted.length - 1, seg, (r, c) => {
    const k = sorted[r]!, a = from + ((to - from) * c) / seg;
    return [(k.x ?? 0) + Math.sin(a) * k.rx, k.y, (k.z ?? 0) + Math.cos(a) * k.rz];
  }, closed);
  if (opts.caps && closed) {
    for (const [ringIndex, up] of [[0, false], [sorted.length - 1, true]] as const) {
      const k = sorted[ringIndex]!, base = mesh.pos.length / 3;
      for (let c = 0; c < seg; c++) mesh.pos.push(...(mesh.pos.slice((ringIndex * seg + c) * 3, (ringIndex * seg + c) * 3 + 3) as V3));
      mesh.pos.push(k.x ?? 0, k.y, k.z ?? 0);
      for (let c = 0; c < seg; c++) {
        const a = base + c, b = base + ((c + 1) % seg);
        up ? mesh.idx.push(a, b, base + seg) : mesh.idx.push(b, a, base + seg);
      }
    }
  }
  return mesh;
}

const spow = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;

/** Суперэллипсоид: e = 1 — эллипсоид, e → 0 — скруглённый брусок. */
export function blob(center: V3, radius: V3, e = 1, detail = 18): Mesh {
  return grid(detail, detail + 4, (r, c) => {
    const lat = -Math.PI / 2 + (Math.PI * r) / detail, lon = (TAU * c) / (detail + 4);
    return [
      center[0] + radius[0] * spow(Math.cos(lat), e) * spow(Math.sin(lon), e),
      center[1] + radius[1] * spow(Math.sin(lat), e),
      center[2] + radius[2] * spow(Math.cos(lat), e) * spow(Math.cos(lon), e),
    ];
  }, true);
}

/** Купол с произвольной нижней кромкой (волосы, шапки). low(azimuth) — угол высоты кромки. */
export function dome(center: V3, radius: V3, low: (azimuth: number) => number, detail = 14): Mesh {
  return grid(detail, 36, (r, c) => {
    const az = (TAU * c) / 36, start = low(az);
    const el = start + ((Math.PI / 2 - start) * r) / detail;
    return [
      center[0] + radius[0] * Math.cos(el) * Math.sin(az),
      center[1] + radius[1] * Math.sin(el),
      center[2] + radius[2] * Math.cos(el) * Math.cos(az),
    ];
  }, true);
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Трубка вдоль пути (цепи, лямки, дужки). */
export function tube(path: V3[], radius: number, opts: { closed?: boolean; segments?: number } = {}): Mesh {
  const seg = opts.segments ?? 8, n = path.length;
  const frames = path.map((p, i) => {
    const next = path[opts.closed ? (i + 1) % n : Math.min(i + 1, n - 1)]!;
    const prev = path[opts.closed ? (i - 1 + n) % n : Math.max(i - 1, 0)]!;
    const t = norm(sub(next, prev));
    const side = norm(cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    return { p, side, up: cross(side, t) };
  });
  const loop = opts.closed ? [...frames, frames[0]!] : frames;
  return grid(loop.length - 1, seg, (r, c) => {
    const f = loop[r]!, a = (TAU * c) / seg;
    return [0, 1, 2].map((i) => f.p[i]! + (Math.cos(a) * f.side[i]! + Math.sin(a) * f.up[i]!) * radius) as V3;
  }, true);
}

export const circle = (center: V3, rx: number, ry: number, rz: number, steps = 24): V3[] =>
  Array.from({ length: steps }, (_, i) => {
    const a = (TAU * i) / steps;
    return [center[0] + Math.sin(a) * rx, center[1] + Math.cos(a) * ry, center[2] + Math.cos(a) * rz];
  });

export function normals(mesh: Mesh): Float32Array {
  const { pos, idx } = mesh;
  const out = new Float32Array(pos.length);
  const at = (i: number): V3 => [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!];
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t]!, idx[t + 1]!, idx[t + 2]!];
    const n = cross(sub(at(b), at(a)), sub(at(c), at(a)));
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) out[v * 3 + k]! += n[k]!;
  }
  // Объединяем нормали совпадающих вершин (полюса), чтобы не было швов.
  for (let i = 0; i < out.length; i += 3) {
    const n = norm([out[i]!, out[i + 1]!, out[i + 2]!]);
    out[i] = n[0]; out[i + 1] = n[1]; out[i + 2] = n[2];
  }
  return out;
}
