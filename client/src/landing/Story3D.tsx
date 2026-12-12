import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { makeCoin } from './coin';
import { chase, clamp, lerp, mountStage, span } from './stage';

const COIN = 0.36;
const TARGET = 0.62;
const DEPTH = 0.34;
const STEPS = 160;

// an ordinary day for a rate: a couple of false starts, then the climb
const PATH = new THREE.CatmullRomCurve3(
  [[-2.9, -0.75], [-2.2, -0.3], [-1.5, -0.8], [-0.8, -0.42], [-0.2, -0.72], [0.5, -0.1], [1.05, TARGET], [1.5, 0.95]].map(([x, y]) => new THREE.Vector3(x, y, 0)),
);
const DOTS = PATH.getSpacedPoints(STEPS);
const HIT = DOTS.findIndex((p) => p.x > 0 && p.y >= TARGET) / STEPS;

const PHONE = new THREE.Vector3(2.15, -0.42, 0.25);

function ribbon(color: string) {
  const pos: number[] = [];
  const idx: number[] = [];
  DOTS.forEach((p, i) => {
    pos.push(p.x, p.y, -DEPTH, p.x, p.y, DEPTH);
    if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.35, side: THREE.DoubleSide }));
}

// what Maria sees
function phoneScreen(paid: string, amount: string) {
  const c = document.createElement('canvas');
  c.width = 360;
  c.height = 720;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0c2340';
  g.fillRect(0, 0, 360, 720);
  g.fillStyle = '#19b07b';
  g.beginPath();
  g.arc(180, 265, 62, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 14;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(152, 267);
  g.lineTo(173, 288);
  g.lineTo(210, 245);
  g.stroke();
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.font = '700 54px "Schibsted Grotesk Variable", system-ui, sans-serif';
  g.fillText(amount, 180, 420, 320);
  g.fillStyle = '#9db4cb';
  g.font = '500 32px "Schibsted Grotesk Variable", system-ui, sans-serif';
  g.fillText(paid, 180, 470, 320);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function phone(paid: string, amount: string) {
  const w = 0.78;
  const h = 1.56;
  const r = 0.13;
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 4, curveSegments: 12 });
  const body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#aebfd0', metalness: 0.9, roughness: 0.3 }));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.4), new THREE.MeshBasicMaterial({ map: phoneScreen(paid, amount), transparent: true, opacity: 0 }));
  screen.position.z = 0.095;
  const off = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.4), new THREE.MeshBasicMaterial({ color: '#081626' }));
  off.position.z = 0.093;
  return { group: new THREE.Group().add(body, off, screen), screen };
}

// One coin, start to finish: set a target, wait for the rate, land as pesos.
// `steps` is the column that scrolls past; how far it has gone is where the story is.
export default function Story3D({ steps, dark, paid, amount }: { steps: RefObject<HTMLElement | null>; dark: boolean; paid: string; amount: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const world = new THREE.Group();

    // the whole day, faint; the part already lived, solid
    const ahead = ribbon(dark ? '#5d7ea6' : '#9dbcd6');
    Object.assign(ahead.material, { transparent: true, opacity: 0.28, depthWrite: false });
    const lived = ribbon(dark ? '#4a7de6' : '#2754ba');
    lived.position.y = 0.004;
    world.add(ahead, lived);

    const glass = new THREE.MeshBasicMaterial({ color: '#00aee6', transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.7), glass);
    plane.rotation.x = -Math.PI / 2;
    plane.position.x = -0.5;
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(plane.geometry), new THREE.LineBasicMaterial({ color: '#00aee6', transparent: true }));
    plane.add(edge);
    world.add(plane);

    // one mark for each time the rate is checked
    const beads = [...Array(13)].map((_, i) => {
      const f = ((i + 0.6) / 13) * HIT;
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), new THREE.MeshBasicMaterial({ color: dark ? '#3c587b' : '#b9cfe0' }));
      bead.position.copy(DOTS[Math.round(f * STEPS)]).add(new THREE.Vector3(0, -0.16, DEPTH));
      world.add(bead);
      return { f, mat: bead.material };
    });
    const idle = new THREE.Color(dark ? '#3c587b' : '#b9cfe0');
    const checked = new THREE.Color('#00aee6');
    const green = new THREE.Color('#19b07b');

    const rings = [0, 1, 2].map(() => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.5, 64), new THREE.MeshBasicMaterial({ color: green, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(DOTS[Math.round(HIT * STEPS)].x, TARGET + 0.01, 0);
      world.add(ring);
      return ring;
    });

    const handset = phone(paid, amount);
    world.add(handset.group);
    const coin = makeCoin();
    world.add(coin);

    const top = DOTS[Math.round(HIT * STEPS)].clone().add(new THREE.Vector3(0, COIN, 0));
    let p = 0;
    let wide = true;

    const stage = mountStage(el, {
      fov: 32,
      onResize: (aspect) => (wide = aspect > 1.15),
      onFrame: (s, { camera, pointer }, dt) => {
        const box = steps.current?.getBoundingClientRect();
        const goal = box ? clamp((window.innerHeight * 0.55 - box.top) / (box.height * 0.82)) : 0;
        p += (goal - p) * chase(dt, 6);

        const set = span(p, 0.04, 0.24);
        const roll = span(p, 0.24, 0.66);
        const fly = span(p, 0.7, 0.93);
        const landed = span(p, 0.9, 0.97);

        // 1. the target comes down to the rate you picked
        plane.position.y = lerp(TARGET + 1.5, TARGET, set);
        const hit = span(p, 0.64, 0.7);
        glass.color.copy(checked).lerp(green, hit);
        edge.material.color.copy(glass.color);
        glass.opacity = set * (0.13 + hit * 0.1);
        edge.material.opacity = set * 0.8;

        // 2. the coin follows the rate there
        const f = roll * HIT;
        const i = clamp(f * STEPS, 0, STEPS - 1);
        const on = DOTS[Math.floor(i)].clone().lerp(DOTS[Math.floor(i) + 1], i % 1);
        lived.geometry.setDrawRange(0, Math.ceil(i) * 6);
        for (const b of beads) b.mat.color.copy(f > b.f ? checked : idle);
        coin.position.set(on.x, on.y + COIN + Math.abs(Math.sin(s * 2)) * 0.03 * (1 - roll), 0);
        coin.rotation.set(0, 0, -((on.x - DOTS[0].x) / COIN) * (1 - span(p, 0.6, 0.66)));
        coin.scale.setScalar(COIN);

        rings.forEach((ring, n) => {
          const k = clamp((p - 0.66 - n * 0.035) / 0.16);
          ring.scale.setScalar(0.5 + k * 3.2);
          ring.material.opacity = k > 0 && k < 1 ? 0.75 * (1 - k) : 0;
        });

        // 3. through the glass, over as pesos, into the phone
        if (fly > 0) {
          coin.position.lerpVectors(top, PHONE.clone().add(new THREE.Vector3(0, 0.1, 0.22)), fly);
          coin.position.y += Math.sin(fly * Math.PI) * 0.75;
          coin.rotation.set(0, fly * Math.PI * 3 - 0.3 * (1 - fly), 0);
          coin.scale.setScalar(COIN * lerp(1, 0.02, landed));
        }
        coin.visible = landed < 0.98;

        const up = span(p, 0.5, 0.68);
        handset.group.position.set(PHONE.x, lerp(-2.6, PHONE.y, up), PHONE.z);
        handset.group.rotation.set(-0.04, -0.3 + Math.sin(s * 0.7) * 0.05, 0.03);
        handset.group.scale.setScalar(1 + Math.sin(landed * Math.PI) * 0.07);
        handset.screen.material.opacity = landed;

        // narrow screens can't hold the whole day, so the camera walks along with the coin
        const z = wide ? 8.2 : 9.2;
        const x = wide ? lerp(-0.35, 0.1, p) : lerp(-1.5, 1.35, span(p, 0.2, 0.85));
        camera.position.set(x + pointer.x * 0.35, 1.35 - pointer.y * 0.25, z);
        camera.lookAt(x, 0, 0);
      },
    });
    stage.scene.add(world);
    return stage.dispose;
  }, [steps, dark, paid, amount]);
  return <div ref={host} aria-hidden className="story-fade absolute inset-0" />;
}
