import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { t } from '../i18n';
import type { PricePoint } from '../lib/types';

const ROYAL = new THREE.Color('#2754ba');
const CYAN = new THREE.Color('#00aee6');
const MIST = new THREE.Color('#b1d4e5');
const NAVY = new THREE.Color('#123962');
const DEEP = new THREE.Color('#25476d');
const BRIGHT = new THREE.Color('#4a7de6');

const SAMPLES = 96;
const HALF_W = 2.6; // x runs from -2.6 to 2.6
const DEPTH = 0.42; // ribbon half-thickness in z
const FLOOR = -1.15;

// Even spacing in time, so a gap in the feed doesn't bunch the ribbon up.
function resample(points: PricePoint[]): number[] {
  if (points.length < 2) {
    return Array.from({ length: SAMPLES }, (_, i) => 64 + Math.sin(i / 9) * 0.08 + Math.sin(i / 3.3) * 0.02);
  }
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const out: number[] = [];
  let j = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const t = t0 + ((t1 - t0) * i) / (SAMPLES - 1);
    while (j < points.length - 2 && points[j + 1].t < t) j++;
    const a = points[j];
    const b = points[j + 1];
    const f = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
    out.push(a.v + (b.v - a.v) * Math.min(1, Math.max(0, f)));
  }
  return out;
}

function buildScene(values: number[], target?: number, dark?: boolean) {
  const floor = dark ? DEEP : MIST;
  const body = dark ? BRIGHT : ROYAL;
  const lo = Math.min(...values, target ?? Infinity);
  const hi = Math.max(...values, target ?? -Infinity);
  const span = hi - lo || 1;
  const yOf = (v: number) => -0.75 + ((v - lo) / span) * 1.65;
  const xOf = (i: number) => -HALF_W + (i / (values.length - 1)) * HALF_W * 2;

  const group = new THREE.Group();

  // top face of the ribbon
  const top: number[] = [];
  const topIdx: number[] = [];
  values.forEach((v, i) => {
    const x = xOf(i);
    const y = yOf(v);
    top.push(x, y, -DEPTH, x, y, DEPTH);
    if (i) {
      const k = i * 2;
      topIdx.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  });
  const topGeo = new THREE.BufferGeometry();
  topGeo.setAttribute('position', new THREE.Float32BufferAttribute(top, 3));
  topGeo.setIndex(topIdx);
  topGeo.computeVertexNormals();
  group.add(
    new THREE.Mesh(
      topGeo,
      new THREE.MeshStandardMaterial({ color: body, roughness: 0.38, metalness: 0.12, side: THREE.DoubleSide }),
    ),
  );

  // front and back curtains, fading towards the floor
  for (const z of [DEPTH, -DEPTH]) {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    values.forEach((v, i) => {
      const x = xOf(i);
      pos.push(x, yOf(v), z, x, FLOOR, z);
      col.push(body.r, body.g, body.b, z > 0 ? 0.55 : 0.25, floor.r, floor.g, floor.b, 0);
      if (i) {
        const k = i * 2;
        idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    geo.setIndex(idx);
    group.add(
      new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      ),
    );
  }

  // bright edge along the front
  const edge = new THREE.BufferGeometry().setFromPoints(values.map((v, i) => new THREE.Vector3(xOf(i), yOf(v) + 0.004, DEPTH)));
  group.add(new THREE.Line(edge, new THREE.LineBasicMaterial({ color: CYAN })));

  // the target: a sheet of glass the price has to reach
  if (target !== undefined) {
    const ty = yOf(target);
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF_W * 2 + 0.5, DEPTH * 2 + 0.9),
      new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = ty;
    group.add(plane);

    const z = DEPTH + 0.45;
    const dash = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-HALF_W - 0.25, ty, z),
      new THREE.Vector3(HALF_W + 0.25, ty, z),
    ]);
    const dashed = new THREE.Line(dash, new THREE.LineDashedMaterial({ color: CYAN, dashSize: 0.12, gapSize: 0.09 }));
    dashed.computeLineDistances();
    group.add(dashed);
  }

  // where the price is now
  const last = new THREE.Vector3(xOf(values.length - 1), yOf(values[values.length - 1]), DEPTH);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 16), new THREE.MeshBasicMaterial({ color: CYAN }));
  dot.position.copy(last);
  group.add(dot);
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.1, 0.13, 40),
    new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.6, side: THREE.DoubleSide }),
  );
  halo.position.copy(last);
  group.add(halo);

  const grid = new THREE.GridHelper(9, 18, floor, floor);
  grid.position.y = FLOOR;
  const gridMat = grid.material as THREE.Material;
  gridMat.transparent = true;
  gridMat.opacity = 0.45;
  group.add(grid);

  return { group, halo };
}

function dispose(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
}

export default function PriceRibbon3D({
  points,
  target,
  still,
  dark,
}: {
  points: PricePoint[];
  target?: number;
  still?: boolean;
  dark?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ setData: (p: PricePoint[], t?: number) => void } | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const small = window.matchMedia('(max-width: 640px)').matches;

    const renderer = new THREE.WebGLRenderer({ antialias: !small, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 2));
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);
    // absolute, so the canvas never props its column open wider than the screen
    Object.assign(renderer.domElement.style, { position: 'absolute', inset: '0', display: 'block', width: '100%', height: '100%' });

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, MIST, 1.15));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(3, 6, 5);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(NAVY, 0.6);
    rim.position.set(-4, 2, -3);
    scene.add(rim);

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(0, 1.5, 8);
    camera.lookAt(0, -0.1, 0);

    const pivot = new THREE.Group();
    pivot.rotation.set(0.06, -0.34, 0);
    scene.add(pivot);
    let current: ReturnType<typeof buildScene> | null = null;

    const setData = (p: PricePoint[], t?: number) => {
      if (current) {
        pivot.remove(current.group);
        dispose(current.group);
      }
      current = buildScene(resample(p), t, dark);
      pivot.add(current.group);
      if (still) renderer.render(scene, camera);
    };
    api.current = { setData };
    setData(points, target);

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      camera.aspect = w / h;
      // keep the whole ribbon in frame on narrow cards
      camera.position.z = w / h < 1.1 ? 9.4 : 8;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    // the card follows the pointer a little, like it's being held
    const aim = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      aim.x = (e.clientX / window.innerWidth - 0.5) * 2;
      aim.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    if (!still) window.addEventListener('pointermove', onMove, { passive: true });

    let visible = true;
    const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    io.observe(el);

    let raf = 0;
    const start = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden) return;
      const t = (now - start) / 1000;
      const ry = -0.34 + Math.sin(t * 0.22) * 0.07 + aim.x * 0.16;
      const rx = 0.06 + aim.y * 0.07;
      pivot.rotation.y += (ry - pivot.rotation.y) * 0.05;
      pivot.rotation.x += (rx - pivot.rotation.x) * 0.05;
      if (current) {
        const s = 1 + ((t * 0.9) % 1) * 1.6;
        current.halo.scale.setScalar(s);
        (current.halo.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - ((t * 0.9) % 1));
        current.halo.lookAt(camera.position);
      }
      renderer.render(scene, camera);
    };
    if (!still) raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      ro.disconnect();
      io.disconnect();
      if (current) dispose(current.group);
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
    // the scene is built once; new data goes through setData below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still, dark]);

  useEffect(() => {
    api.current?.setData(points, target);
  }, [points, target]);

  return <div ref={host} className="absolute inset-0 overflow-hidden" aria-label={t('The rate over the last 24 hours')} role="img" />;
}
