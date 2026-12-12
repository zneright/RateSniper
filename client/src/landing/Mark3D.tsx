import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { MARK_A, MARK_B } from '../components/Logo';
import { chase, mountStage } from './stage';

// the logo artwork is 1129 x 895, y pointing down
function shard(points: string, color: string, metalness: number) {
  const pts = points.split(' ').map((p) => {
    const [x, y] = p.split(',').map(Number);
    return new THREE.Vector2((x - 564) / 400, (448 - y) / 400);
  });
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.22, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.025, bevelSegments: 4 });
  geo.translate(0, 0, -0.11);
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, metalness, roughness: 0.24 }));
}

// The two halves of the logo, sliding in along the cut and locking together as it comes into view.
export default function Mark3D({ still }: { still?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const a = shard(MARK_A, '#eaf2fa', 0.75);
    const b = shard(MARK_B, '#19b07b', 0.6);
    const mark = new THREE.Group().add(a, b);
    let gap = still ? 0 : 1;
    const stage = mountStage(el, {
      still,
      onFrame: (s, { pointer }, dt) => {
        const box = el.getBoundingClientRect();
        const far = Math.abs(box.top + box.height / 2 - window.innerHeight * 0.55) / window.innerHeight;
        const goal = still ? 0 : Math.max(0, far - 0.16) * 2.4;
        gap += (goal - gap) * chase(dt, 4.5);
        // the cut runs up and to the right
        a.position.set(-gap * 1.1, gap * -0.45, gap * 0.5);
        b.position.set(gap * 1.1, gap * 0.45, gap * -0.5);
        mark.rotation.set(0.1 + pointer.y * 0.2, -0.42 + Math.sin(s * 0.5) * 0.22 + pointer.x * 0.3, 0);
      },
    });
    stage.camera.position.z = 5.8;
    stage.scene.add(mark);
    return stage.dispose;
  }, [still]);
  return <div ref={host} aria-hidden className="absolute inset-0" />;
}
