import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Category, ItemArt } from '../../../shared/domain.ts';
import { GARMENTS, buildGarment, findBody } from './garments.ts';

export type Worn = Partial<Record<Category, ItemArt>>;

export type Gender = 'male' | 'female';

/** Риг-персонаж Quaternius (CC0): скелет и текстуры из .glb, без процедурной геометрии. */
export function HumanView({ gender, focus = 'body', worn = {} }: { gender: Gender; focus?: 'body' | 'head'; worn?: Worn }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState<{ holder: THREE.Object3D; body: THREE.SkinnedMesh } | null>(null);
  const wornKey = JSON.stringify(['top', 'outer', 'legs', 'shoes', 'head', 'accessory'].map((c) => worn[c as Category] ?? null));
  const focusRef = useRef(focus);
  focusRef.current = focus;

  useEffect(() => {
    const el = canvas.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x202028, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 3, 3);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xd8ff3e, 0.8);
    rim.position.set(-3, 2, -2);
    scene.add(rim);

    let model: THREE.Object3D | null = null;
    let restBones: { spine?: THREE.Object3D; neck?: THREE.Object3D } = {};
    let yaw = -0.35;
    let frame = 0;
    const target = new THREE.Vector3();

    const resize = () => {
      const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    new GLTFLoader().load(`/models/${gender}.glb`, (gltf) => {
      // Файлы из FBX приходят с осью Z вверх: поворачиваем в систему three.js (Y вверх).
      const holder = new THREE.Group();
      holder.rotation.x = -Math.PI / 2;
      holder.add(gltf.scene);
      holder.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(holder);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      holder.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
      holder.userData.height = size.y;
      // Поза покоя: руки опущены вдоль тела, лёгкое дыхание. Полные анимации подключим отдельно.
      const bones: Record<string, THREE.Object3D> = {};
      holder.traverse((o) => { if (o.name) bones[o.name] = o; });
      const rest = (name: string, z: number) => { const b = bones[name]; if (b) b.rotation.z += z; };
      rest('upperarm_l', -1.25);
      rest('upperarm_r', 1.25);
      restBones = { spine: bones['spine_02'], neck: bones['neck_01'] };
      model = holder;
      scene.add(holder);
      const body = findBody(holder);
      if (body) setReady({ holder, body });
    }, undefined, () => setFailed(true));

    const loop = () => {
      frame = requestAnimationFrame(loop);
      yaw += 0.004;
      const t = performance.now() / 1000;
      if (restBones.spine) restBones.spine.rotation.x += (Math.sin(t * 1.6) * 0.012 - (restBones.spine.userData.breath ?? 0));
      if (restBones.spine) restBones.spine.userData.breath = Math.sin(t * 1.6) * 0.012;
      if (model) {
        const h = (model.userData.height as number) || 1.8;
        const head = focusRef.current === 'head';
        const dist = head ? h * 0.9 : h * 2.1;
        target.set(0, head ? h * 0.85 : h * 0.5, 0);
        camera.position.set(Math.sin(yaw) * dist, target.y, Math.cos(yaw) * dist);
        camera.lookAt(target);
        model.rotation.y = 0;
      }
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      renderer.dispose();
    };
  }, [gender]);

  // Одежда: пересобираем при смене вещей. Старые меши освобождаем.
  useEffect(() => {
    if (!ready) return;
    const group = new THREE.Group();
    ready.holder.add(group);
    for (const cat of ['shoes', 'legs', 'top', 'outer'] as const) { // head и accessory пока не выводим: голова отдельный меш, шарф садится на грудь
      const art = worn[cat];
      if (!art) continue;
      const spec = GARMENTS[cat](art.color, art.model);
      const mesh = buildGarment(ready.body, spec);
      if (mesh) group.add(mesh);
    }
    return () => {
      ready.holder.remove(group);
      group.traverse((o) => { if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose(); });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, wornKey]);

  if (failed) return <div className="stage-fallback">3D не загрузилось</div>;
  return <canvas ref={canvas} className="human-canvas" />;
}
