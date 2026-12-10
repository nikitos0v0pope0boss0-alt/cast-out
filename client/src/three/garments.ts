/**
 * Одежда на риге: берём треугольники тела нужной области (по доминирующей кости),
 * сдвигаем наружу по нормали и привязываем к тем же костям. Поэтому вещь сидит точно по фигуре и движется с ней.
 */
import * as THREE from 'three';

export interface GarmentSpec { bones: string[]; offset: number; color: string; roughness?: number; /** только поверхность, смотрящая вверх (для шапок) */ minNormalY?: number }

/** Области тела для каждой категории одежды. Толщина offset — в метрах (фигура ≈ 1.8). */
export const GARMENTS: Record<'top' | 'outer' | 'legs' | 'shoes' | 'head' | 'accessory', (color: string, model: string) => GarmentSpec> = {
  head: (color, model) => ({ bones: ['Head'], offset: 0.018, color, minNormalY: model === 'cap' ? 0.35 : 0.1 }),
  accessory: (color) => ({ bones: ['neck_01', 'spine_03'], offset: 0.022, color }),
  top: (color, model) => ({
    bones: ['spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r'],
    offset: model === 'tank' ? 0.008 : model === 'sweater' ? 0.02 : 0.012, color,
  }),
  outer: (color, model) => ({
    bones: ['spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r'],
    offset: model === 'puffer' ? 0.05 : model === 'coat' ? 0.035 : 0.03, color,
  }),
  legs: (color, model) => ({
    bones: model === 'shorts' ? ['pelvis', 'thigh_l', 'thigh_r'] : ['pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r'],
    offset: model === 'wide' || model === 'cargo' ? 0.025 : 0.012, color,
  }),
  shoes: (color) => ({ bones: ['foot_l', 'foot_r', 'ball_l', 'ball_r'], offset: 0.025, color }),
};

/** Главный меш тела — самый большой по числу вершин среди скиннутых. */
export function findBody(root: THREE.Object3D): THREE.SkinnedMesh | null {
  let best: THREE.SkinnedMesh | null = null;
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
      const m = o as THREE.SkinnedMesh;
      if (!best || m.geometry.attributes.position!.count > best.geometry.attributes.position!.count) best = m;
    }
  });
  return best;
}

export function buildGarment(body: THREE.SkinnedMesh, spec: GarmentSpec): THREE.SkinnedMesh | null {
  const geo = body.geometry;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const pos = geo.attributes.position!, nrm = geo.attributes.normal!;
  const sIdx = geo.attributes.skinIndex!, sW = geo.attributes.skinWeight!;
  const wanted = new Set(spec.bones.map((n) => body.skeleton.bones.findIndex((b) => b.name === n)).filter((i) => i >= 0));
  if (!wanted.size) return null;

  const dominant = (v: number) => {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) { const w = sW.getComponent(v, k); if (w > bw) { bw = w; best = k; } }
    return sIdx.getComponent(v, best);
  };
  const ok = new Uint8Array(pos.count);
  for (let v = 0; v < pos.count; v++) ok[v] = wanted.has(dominant(v)) ? 1 : 0;
  const minY = spec.minNormalY;
  if (minY !== undefined) for (let v = 0; v < pos.count; v++) if (nrm.getY(v) < minY) ok[v] = 0;

  const index = geo.index ? Array.from(geo.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  const P: number[] = [], N: number[] = [], SI: number[] = [], SW: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const tri = [index[t]!, index[t + 1]!, index[t + 2]!];
    if (!tri.every((v) => ok[v])) continue;
    for (const v of tri) {
      const nx = nrm.getX(v), ny = nrm.getY(v), nz = nrm.getZ(v);
      P.push(pos.getX(v) + nx * spec.offset, pos.getY(v) + ny * spec.offset, pos.getZ(v) + nz * spec.offset);
      N.push(nx, ny, nz);
      for (let k = 0; k < 4; k++) { SI.push(sIdx.getComponent(v, k)); SW.push(sW.getComponent(v, k)); }
    }
  }
  if (!P.length) return null;

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  const mat = new THREE.MeshStandardMaterial({ color: spec.color, roughness: spec.roughness ?? 0.82, metalness: 0, side: THREE.DoubleSide });
  const mesh = new THREE.SkinnedMesh(g, mat);
  mesh.bind(body.skeleton, body.bindMatrix);
  return mesh;
}
