import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * 3D-модель кейса (статичная, без анимации крышки).
 * Открытие — вспышка и появление вещи над кейсом, как в основной анимации открытия.
 * Если модель не загрузилась, показываем запасной вариант (fallback), игра не падает.
 */
export function CaseModel({ spin = true, height = 180, tint }: { spin?: boolean; height?: number; tint?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, height);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(3, 5, 4); scene.add(key);
    const camera = new THREE.PerspectiveCamera(30, el.clientWidth / height, 0.01, 100);
    const holder = new THREE.Group(); scene.add(holder);
    let frame = 0; let alive = true;

    new GLTFLoader().load('/models/case.glb', (gltf) => {
      if (!alive) return;
      const model = gltf.scene;
      if (tint) model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) { const std = m as THREE.MeshStandardMaterial; if (std.color) std.color.set(tint); }
      });
      holder.add(model);
      holder.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(holder);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      model.position.sub(center);
      const dist = Math.max(size.x, size.y, size.z) * 1.9;
      camera.position.set(dist * 0.7, dist * 0.55, dist * 0.8);
      camera.lookAt(0, 0, 0);
      const tick = () => {
        if (!alive) return;
        if (spin) holder.rotation.y += 0.006;
        renderer.render(scene, camera);
        frame = requestAnimationFrame(tick);
      };
      tick();
    }, undefined, () => { if (alive) setFailed(true); });

    return () => {
      alive = false; cancelAnimationFrame(frame);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [spin, height, tint]);

  if (failed) return <div className="case-model-fallback" style={{ height }} aria-hidden />;
  return <div ref={host} className="case-model" style={{ height }} />;
}

/** Свой оттенок для каждого кейса: стабильный по номеру (C01…C50), без повторов в соседних кейсах. */
export function caseTint(slug: string): string {
  const n = Number(slug.replace(/\D/g, '')) || 1;
  return `hsl(${(n * 47) % 360}, 55%, 62%)`;
}
