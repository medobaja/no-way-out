// bossarena.js — the final-boss chamber: one big OPEN room (not the maze) with a
// tall ceiling and solid perimeter walls, so there's space to dodge the boss.
// Exposes the same interface as createLevel() (collide/groundHeightAt/losClear/
// spawnPoints/solids/...) plus a bossSpawn point.
import * as THREE from 'three';

const SIZE = 42; // arena floor is SIZE x SIZE metres
const H = 8;     // tall ceiling for the big boss

function stoneTexture(base, dark) {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = `#${base.toString(16).padStart(6, '0')}`; x.fillRect(0, 0, s, s);
  x.strokeStyle = `#${dark.toString(16).padStart(6, '0')}`; x.lineWidth = 2;
  for (let k = 0; k < 14; k++) { // cracks
    x.beginPath(); let px = Math.random() * s, py = Math.random() * s; x.moveTo(px, py);
    for (let i = 0; i < 3; i++) { px += (Math.random() - 0.5) * 50; py += (Math.random() - 0.5) * 50; x.lineTo(px, py); }
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function createBossArena() {
  const group = new THREE.Group();

  const floorTex = stoneTexture(0x2c2722, 0x14110d); floorTex.repeat.set(8, 8);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(SIZE / 2, 0, SIZE / 2); group.add(floor);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE),
    new THREE.MeshStandardMaterial({ color: 0x0a0908, roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2; ceiling.position.set(SIZE / 2, H, SIZE / 2); group.add(ceiling);

  // A faint blood-red arena ring on the floor (the dueling ground).
  const ring = new THREE.Mesh(new THREE.RingGeometry(15, 15.6, 48),
    new THREE.MeshBasicMaterial({ color: 0x5a1010, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(SIZE / 2, 0.02, SIZE / 2); group.add(ring);

  // 4 thick perimeter walls (individual meshes so shots stop at them).
  const wallTex = stoneTexture(0x39332b, 0x1a1610); wallTex.repeat.set(10, 2);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 1 });
  const T = 1, solidWalls = [];
  const mkWall = (w, d, x, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), wallMat); m.position.set(x, H / 2, z); group.add(m); solidWalls.push(m); };
  mkWall(SIZE + 2 * T, T, SIZE / 2, -T / 2);
  mkWall(SIZE + 2 * T, T, SIZE / 2, SIZE + T / 2);
  mkWall(T, SIZE, -T / 2, SIZE / 2);
  mkWall(T, SIZE, SIZE + T / 2, SIZE / 2);

  // Rubble around the edges for atmosphere (decorative; out of the dodge space).
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x231f1a, roughness: 1 });
  for (let k = 0; k < 16; k++) {
    const edge = k % 4, t = 3 + Math.random() * (SIZE - 6);
    const off = 1.4 + Math.random() * 1.2;
    const x = edge === 2 ? off : edge === 3 ? SIZE - off : t;
    const z = edge === 0 ? off : edge === 1 ? SIZE - off : t;
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3 + Math.random() * 0.5, 0), rubbleMat);
    r.position.set(x, 0.1 + Math.random() * 0.2, z); r.rotation.set(Math.random(), Math.random(), Math.random());
    group.add(r);
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const collide = (x, z, r) => ({ x: clamp(x, r + 0.2, SIZE - r - 0.2), z: clamp(z, r + 0.2, SIZE - r - 0.2) });

  return {
    group, collide,
    groundHeightAt: () => 0,
    losClear: () => true,
    randomFloorPoint: () => ({ x: 5 + Math.random() * (SIZE - 10), z: 5 + Math.random() * (SIZE - 10) }),
    spawnPoints: [{ x: SIZE / 2, z: SIZE - 5 }, { x: SIZE / 2 - 2.6, z: SIZE - 5 }, { x: SIZE / 2 + 2.6, z: SIZE - 5 }],
    bossSpawn: { x: SIZE / 2, z: 8 },
    exitPoint: null, setExitLocked() {}, interactables: [], corpses: [],
    solids: [floor, ceiling, ...solidWalls],
    bounds: { minX: 0, maxX: SIZE, minZ: 0, maxZ: SIZE }, ceilingY: H,
  };
}
