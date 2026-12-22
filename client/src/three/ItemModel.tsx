import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ItemDef } from '../../../shared/domain.ts';
import { ItemImage } from '../components/ui';

/** Карта slug → пути к моделям (male/female). Грузится один раз на сессию. */
type ModelMap = Record<string, { male?: string; female?: string }>;
let manifest: Promise<ModelMap> | null = null;
function loadManifest(): Promise<ModelMap> {
  manifest ??= fetch('/models/items/manifest.json')
    .then((r) => (r.ok ? (r.json() as Promise<ModelMap>) : {}))
    .catch(() => ({} as ModelMap));
  return manifest;
}

/** Женские вещи — женская модель, унисекс — мужская (если нет, то любая доступная). */
export function pickModelPath(entry: { male?: string; female?: string } | undefined, gender: ItemDef['gender']): string | undefined {
  if (!entry) return undefined;
  return gender === 'female' ? entry.female ?? entry.male : entry.male ?? entry.female;
}

export function ItemViewer({ item, height = 220 }: { item: ItemDef; height?: number }) {
  const [path, setPath] = useState<string | undefined>(undefined);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    loadManifest().then((m) => { if (alive) setPath(pickModelPath(m[item.slug], item.gender)); });
    return () => { alive = false; };
  }, [item.slug, item.gender]);

  // Пока манифест не загружен или у вещи нет модели — обычная картинка.
  if (!path) return <ItemImage item={item} />;
  return <div className="item-model-wrap">
    {!ready && <ItemImage item={item} />}
    <ModelCanvas path={path} height={height} onReady={() => setReady(true)} />
  </div>;
}

function ModelCanvas({ path, height, onReady }: { path: string; height: number; onReady: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, height);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(3, 5, 4); scene.add(key);
    const camera = new THREE.PerspectiveCamera(30, el.clientWidth / height, 0.01, 100);
    const holder = new THREE.Group(); scene.add(holder);
    let frame = 0; let alive = true;
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    new GLTFLoader().load(path, (gltf) => {
      if (!alive) return;
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        geometries.push(mesh.geometry);
        (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => materials.push(m));
      });
      holder.add(gltf.scene);
      holder.updateMatrixWorld(true);
      // Модель нормализуем: центр в начале координат, высота ~1.6 единицы.
      const box = new THREE.Box3().setFromObject(holder);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      holder.position.sub(center);
      const dist = (Math.max(size.y, 0.001) / 2) / Math.tan(THREE.MathUtils.degToRad(15)) * 1.15;
      camera.position.set(0, size.y * 0.1, dist);
      camera.lookAt(0, 0, 0);
      onReady();
    }, undefined, () => { if (alive) setFailed(true); });

    const tick = () => {
      holder.rotation.y += 0.008;
      renderer.render(scene, camera);
      frame = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      renderer.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer.domElement.remove();
    };
  }, [path, height, onReady]);

  if (failed) return null;
  return <div ref={host} className="item-model" style={{ height }} />;
}
