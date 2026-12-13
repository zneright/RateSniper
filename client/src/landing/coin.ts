import * as THREE from 'three';

const metal = (color: string, roughness = 0.26) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness });

// rounded strokes sunk halfway into the face, so the sign reads as struck into the metal
function stroke(points: THREE.Vector3[], width: number, mat: THREE.Material) {
  const g = new THREE.Group();
  const curve = points.length > 2 ? new THREE.CatmullRomCurve3(points) : new THREE.LineCurve3(points[0], points[1]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, points.length > 2 ? 72 : 1, width, 14), mat));
  for (const p of [points[0], points[points.length - 1]]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(width, 16, 12), mat);
    cap.position.copy(p);
    g.add(cap);
  }
  return g;
}

const v = (x: number, y: number) => new THREE.Vector3(x, y, 0);
const arc = (cx: number, cy: number, r: number, from: number, to: number, n = 18) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = THREE.MathUtils.degToRad(from + ((to - from) * i) / n);
    return v(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  });

function dollar(mat: THREE.Material) {
  const g = new THREE.Group();
  g.add(stroke([...arc(0, 0.19, 0.2, 25, 270), ...arc(0, -0.21, 0.2, 90, -155).slice(1)], 0.052, mat));
  g.add(stroke([v(0, 0.53), v(0, -0.55)], 0.036, mat));
  return g;
}

// a house: wherever home is, the money ends up there
function house(mat: THREE.Material) {
  const g = new THREE.Group();
  const line = (...points: THREE.Vector3[]) => points.slice(1).forEach((p, i) => g.add(stroke([points[i], p], 0.048, mat)));
  line(v(-0.5, 0.03), v(0, 0.48), v(0.5, 0.03));
  line(v(-0.34, 0.14), v(-0.34, -0.44), v(0.34, -0.44), v(0.34, 0.14));
  line(v(-0.1, -0.42), v(-0.1, -0.12), v(0.1, -0.12), v(0.1, -0.42));
  return g;
}

// A coin of radius 1: dollars on the front (+z), home on the back.
export function makeCoin() {
  const coin = new THREE.Group();
  const steel = metal('#c9d6e4', 0.22);

  // half the outline, spun round: raised rim, rounded edge, flat middle
  const outline = [
    [0, -0.06], [0.8, -0.06], [0.83, -0.095], [0.95, -0.095], [0.99, -0.07], [1, -0.04],
    [1, 0.04], [0.99, 0.07], [0.95, 0.095], [0.83, 0.095], [0.8, 0.06], [0, 0.06],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(outline, 96), steel);
  body.rotation.x = Math.PI / 2;
  coin.add(body);

  // the ridges round the edge
  const count = 110;
  const ridges = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.017, 0.017, 0.11, 6), steel, count);
  const at = new THREE.Object3D();
  at.rotation.x = Math.PI / 2;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    at.position.set(Math.cos(a) * 0.988, Math.sin(a) * 0.988, 0);
    at.updateMatrix();
    ridges.setMatrixAt(i, at.matrix);
  }
  coin.add(ridges);

  for (const [color, sign, back] of [
    ['#2f63cf', dollar, false],
    ['#e0a93c', house, true],
  ] as const) {
    const face = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.8, 72), metal(color, 0.34));
    disc.position.z = 0.064;
    const mark = sign(steel);
    mark.position.z = 0.07;
    mark.scale.setScalar(1.12);
    face.add(disc, mark);
    if (back) face.rotation.y = Math.PI;
    coin.add(face);
  }
  return coin;
}
