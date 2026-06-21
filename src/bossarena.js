// bossarena.js — the final-boss chamber: one BIG, grand, ruined open hall (not the
// maze) with a tall ceiling, broken stone columns, a backdrop archway and glowing
// braziers — an Elden-Ring-style dueling ground with lots of room to dodge.
// Exposes the same interface as createLevel() (collide/groundHeightAt/losClear/
// spawnPoints/solids/...) plus a bossSpawn point. Decorative props (columns / arch
// / braziers / rubble) don't collide — the central floor stays a clean open arena.
import * as THREE from 'three';

const SIZE = 60; // arena floor is SIZE x SIZE metres (big + epic)
const H = 16;    // tall, grand ceiling for the towering boss

function stoneTexture(base, dark) {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = `#${base.toString(16).padStart(6, '0')}`; x.fillRect(0, 0, s, s);
  x.strokeStyle = `#${dark.toString(16).padStart(6, '0')}`; x.lineWidth = 2;
  for (let k = 0; k < 16; k++) { // cracks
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

  const floorTex = stoneTexture(0x2a2420, 0x120e0a); floorTex.repeat.set(10, 10);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(SIZE / 2, 0, SIZE / 2); group.add(floor);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE),
    new THREE.MeshStandardMaterial({ color: 0x070606, roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2; ceiling.position.set(SIZE / 2, H, SIZE / 2); group.add(ceiling);

  // A grand blood-red dueling ring on the floor (the duelling ground), with an
  // inner glow ring for drama.
  for (const [ri, ro, col, op] of [[20, 20.8, 0x6a1212, 0.5], [8, 8.4, 0x8a1818, 0.4]]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(ri, ro, 56),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(SIZE / 2, 0.02, SIZE / 2); group.add(ring);
  }

  // 4 thick perimeter walls (individual meshes so shots stop at them).
  const wallTex = stoneTexture(0x37312a, 0x171210); wallTex.repeat.set(12, 4);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 1 });
  const T = 1.5, solidWalls = [];
  const mkWall = (w, d, x, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), wallMat); m.position.set(x, H / 2, z); group.add(m); solidWalls.push(m); };
  mkWall(SIZE + 2 * T, T, SIZE / 2, -T / 2);
  mkWall(SIZE + 2 * T, T, SIZE / 2, SIZE + T / 2);
  mkWall(T, SIZE, -T / 2, SIZE / 2);
  mkWall(T, SIZE, SIZE + T / 2, SIZE / 2);

  // --- Tall broken stone columns ringing the arena (grand ruined-hall look). One
  //     InstancedMesh; per-instance height makes some full, some snapped short.
  //     Placed near the walls so the central dueling ground stays open. ---
  const colMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 });
  const colPts = [];
  const margin = 5.5;
  for (let k = 0; k < 7; k++) {                       // along the two long sides
    const t = margin + (k / 6) * (SIZE - 2 * margin);
    colPts.push([margin, t]); colPts.push([SIZE - margin, t]);
  }
  for (let k = 1; k < 6; k++) {                        // along the two ends (skip corners)
    const t = margin + (k / 6) * (SIZE - 2 * margin);
    colPts.push([t, margin]); colPts.push([t, SIZE - margin]);
  }
  const colGeo = new THREE.CylinderGeometry(1.0, 1.15, H, 14);
  const columns = new THREE.InstancedMesh(colGeo, colMat, colPts.length);
  const cd = new THREE.Object3D();
  colPts.forEach(([x, z], i) => {
    const hScale = 0.5 + Math.random() * 0.5;          // broken (short) .. full height
    cd.position.set(x, (H * hScale) / 2, z);
    cd.scale.set(1, hScale, 1);
    cd.rotation.set(0, Math.random() * 0.4, 0);
    cd.updateMatrix(); columns.setMatrixAt(i, cd.matrix);
  });
  columns.instanceMatrix.needsUpdate = true; columns.computeBoundingSphere(); group.add(columns);

  // --- A grand stone archway behind the boss (the backdrop you approach toward). ---
  const archMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 1 });
  const arch = new THREE.Group();
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(1.6, 9, 1.6), archMat);
    leg.position.set(sx * 3.2, 4.5, 0); arch.add(leg);
  }
  const lintelTop = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.8, 8, 24, Math.PI), archMat);
  lintelTop.position.set(0, 9, 0); arch.add(lintelTop);
  arch.position.set(SIZE / 2, 0, 3.5); group.add(arch);

  // --- Glowing braziers around the ring (warm light + drama). A handful of point
  //     lights only (budget-friendly); the rest is emissive glow. ---
  const brazierMat = new THREE.MeshStandardMaterial({ color: 0x2a221a, roughness: 0.9 });
  const fireMat = new THREE.MeshStandardMaterial({ color: 0xffb24a, emissive: 0xff7a18, emissiveIntensity: 2.4, roughness: 0.5 });
  const brazierSpots = [[SIZE / 2 - 12, SIZE / 2 - 12], [SIZE / 2 + 12, SIZE / 2 - 12], [SIZE / 2 - 12, SIZE / 2 + 12], [SIZE / 2 + 12, SIZE / 2 + 12]];
  brazierSpots.forEach(([x, z], i) => {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 2.2, 10), brazierMat);
    stem.position.set(x, 1.1, z); group.add(stem);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.35, 0.4, 12), brazierMat);
    bowl.position.set(x, 2.3, z); group.add(bowl);
    const fire = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 10), fireMat);
    fire.position.set(x, 2.6, z); fire.scale.y = 1.3; group.add(fire);
    if (i < 2) { const lt = new THREE.PointLight(0xff8a3a, 1.4, 22); lt.position.set(x, 3, z); group.add(lt); } // 2 real lights
  });

  // --- Rubble scattered for atmosphere (decorative; one InstancedMesh). ---
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x201b16, roughness: 1 });
  const rubGeo = new THREE.DodecahedronGeometry(0.5, 0);
  const rubble = new THREE.InstancedMesh(rubGeo, rubbleMat, 26);
  const rd = new THREE.Object3D();
  for (let k = 0; k < 26; k++) {
    const edge = k % 4, t = 3 + Math.random() * (SIZE - 6), off = 2 + Math.random() * 3.5;
    const x = edge === 2 ? off : edge === 3 ? SIZE - off : t;
    const z = edge === 0 ? off : edge === 1 ? SIZE - off : t;
    rd.position.set(x, 0.15 + Math.random() * 0.3, z);
    rd.scale.setScalar(0.5 + Math.random() * 1.0);
    rd.rotation.set(Math.random(), Math.random(), Math.random());
    rd.updateMatrix(); rubble.setMatrixAt(k, rd.matrix);
  }
  rubble.instanceMatrix.needsUpdate = true; rubble.computeBoundingSphere(); group.add(rubble);

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const collide = (x, z, r) => ({ x: clamp(x, r + 0.2, SIZE - r - 0.2), z: clamp(z, r + 0.2, SIZE - r - 0.2) });

  return {
    group, collide,
    groundHeightAt: () => 0,
    losClear: () => true,
    randomFloorPoint: () => ({ x: 6 + Math.random() * (SIZE - 12), z: 6 + Math.random() * (SIZE - 12) }),
    // Players spawn at the FAR end and approach the boss (who looms by the archway).
    spawnPoints: [{ x: SIZE / 2, z: SIZE - 7 }, { x: SIZE / 2 - 3, z: SIZE - 7 }, { x: SIZE / 2 + 3, z: SIZE - 7 }],
    bossSpawn: { x: SIZE / 2, z: 11 },
    exitPoint: null, setExitLocked() {}, interactables: [], corpses: [],
    solids: [floor, ceiling, ...solidWalls, columns],
    bounds: { minX: 0, maxX: SIZE, minZ: 0, maxZ: SIZE }, ceilingY: H,
  };
}
