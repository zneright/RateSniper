import { useEffect, useRef } from 'react';
import { makeCoin } from './coin';
import { chase, clamp, ease, mountStage } from './stage';

const HOLD = 2.4; // seconds showing each side
const FLIP = 1.1;

// Rests on a side, flips to the other, rests again. Scrolling turns it too.
function turn(seconds: number) {
  const round = seconds / (HOLD + FLIP);
  const n = Math.floor(round);
  return Math.PI * (n + ease(clamp(((round - n) * (HOLD + FLIP) - HOLD) / FLIP)));
}

export default function HeroCoin3D({ still }: { still?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const coin = makeCoin();
    let yaw = 0;
    const stage = mountStage(el, {
      still,
      onFrame: (s, { pointer }, dt) => {
        const goal = turn(s) + window.scrollY * 0.004;
        yaw = still ? -0.4 : yaw + (goal - yaw) * chase(dt, 9);
        coin.rotation.set(0.16 + pointer.y * 0.18, yaw - 0.38 + pointer.x * 0.22, 0.14);
        coin.position.y = still ? 0 : Math.sin(s * 1.1) * 0.05;
      },
    });
    stage.camera.position.z = 4.5;
    stage.scene.add(coin);
    return stage.dispose;
  }, [still]);
  return <div ref={host} aria-hidden className="absolute inset-0" />;
}
