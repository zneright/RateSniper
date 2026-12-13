import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
export const ease = (f: number) => f * f * (3 - 2 * f);
// how far v has moved from a to b, eased
export const span = (v: number, a: number, b: number) => ease(clamp((v - a) / (b - a)));

// how much of the way to go this frame, so slow screens catch up in the same time as fast ones
export const chase = (dt: number, speed: number) => 1 - Math.exp(-dt * speed);

export interface Stage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  // -1 to 1 across the window
  pointer: { x: number; y: number };
  draw: () => void;
  dispose: () => void;
}

interface Options {
  fov?: number;
  // one frame, then nothing moves
  still?: boolean;
  onResize?: (aspect: number, camera: THREE.PerspectiveCamera) => void;
  onFrame: (seconds: number, stage: Stage, dt: number) => void;
}

// Canvas, lights and loop shared by the landing scenes. Nothing is drawn while it's off screen.
export function mountStage(el: HTMLElement, { fov = 30, still, onResize, onFrame }: Options): Stage {
  const small = window.matchMedia('(max-width: 640px)').matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 1.75));
  renderer.setClearColor(0x000000, 0);
  // absolute, so the canvas never props its column open wider than the screen
  Object.assign(renderer.domElement.style, { position: 'absolute', inset: '0', display: 'block', width: '100%', height: '100%' });
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  pmrem.dispose();
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(3, 5, 6);
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 60);
  const stage: Stage = {
    scene,
    camera,
    pointer: { x: 0, y: 0 },
    draw: () => renderer.render(scene, camera),
    dispose,
  };

  const begun = performance.now();
  let last = begun;
  const frame = () => {
    const now = performance.now();
    onFrame(still ? 0 : (now - begun) / 1000, stage, Math.min((now - last) / 1000, 0.25));
    last = now;
    stage.draw();
  };

  const ro = new ResizeObserver(() => {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = `${w}px`;
    renderer.domElement.style.height = `${h}px`;
    camera.aspect = w / h;
    onResize?.(camera.aspect, camera);
    camera.updateProjectionMatrix();
    frame();
  });
  ro.observe(el);

  const onMove = (e: PointerEvent) => {
    stage.pointer.x = (e.clientX / window.innerWidth - 0.5) * 2;
    stage.pointer.y = (e.clientY / window.innerHeight - 0.5) * 2;
  };
  let visible = true;
  const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
  io.observe(el);
  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (visible && !document.hidden) frame();
  };
  if (!still) {
    window.addEventListener('pointermove', onMove, { passive: true });
    raf = requestAnimationFrame(loop);
  }

  function dispose() {
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onMove);
    ro.disconnect();
    io.disconnect();
    disposeAll(scene);
    disposeAll(room);
    env.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }
  return stage;
}

export function disposeAll(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mats = (Array.isArray(m.material) ? m.material : [m.material]).filter(Boolean) as (THREE.Material & { map?: THREE.Texture | null })[];
    for (const mat of mats) {
      mat.map?.dispose();
      mat.dispose();
    }
  });
}
