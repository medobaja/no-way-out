// decorations.js — scatters Backrooms set-dressing through a level: hand-scrawled
// wall graffiti, blood/water stains on walls + carpet, and the odd desk, chair,
// or slumped body. All procedural (canvas textures + primitives), all parented to
// the level's group so they're disposed with it. Props are decorative only (no
// collision) — clutter you walk past, like the real Backrooms.
import * as THREE from 'three';
import { makeWallButton, makeRadio, makeTV, makeFramedPainting, PAINTINGS } from './interactables.js';

const GRAFFITI = [
  'HELP', 'DO YOU TRUST ME?', 'HERE', 'NO WAY OUT', 'TURN BACK',
  'IT SEES YOU', 'NO REASON TO BE SCARED', 'WHY', 'RUN',
];

// ctx = { group, TILE, WALL_H, cols, rows, isWall, tileCenter, floorTiles, spawnPoints, exitPoint }
export function addDecorations(ctx) {
  const { group, TILE, cols, rows, isWall, tileCenter, floorTiles, spawnPoints, exitPoint, colliders, interactables } = ctx;

  // Keep set-dressing away from the spawn area and the exit.
  const blocked = (i, j) => {
    const cx = (i + 0.5) * TILE, cz = (j + 0.5) * TILE;
    for (const s of spawnPoints) if (Math.hypot(cx - s.x, cz - s.z) < 5) return true;
    return Math.hypot(cx - exitPoint.x, cz - exitPoint.z) < 4.5;
  };

  // Interior wall/pillar faces (a solid tile with an open-floor neighbour we can
  // see). Each face = { i, j, dx, dz } where (dx,dz) points into the room.
  const faces = [];
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (!isWall(i, j)) continue;
    for (const [dx, dz] of NB) {
      const ni = i + dx, nj = j + dz;
      if (ni < 0 || ni >= cols || nj < 0 || nj >= rows) continue;
      if (!isWall(ni, nj) && !blocked(ni, nj)) faces.push({ i, j, dx, dz });
    }
  }
  shuffle(faces);

  // Scale set-dressing with the level size (capped) so bigger mazes aren't
  // barren but stay light for 3 split-screen views.
  const area = floorTiles.length;
  const nGraffiti = Math.min(14, Math.max(7, Math.round(area / 95)));
  const nWallStain = Math.min(12, Math.max(6, Math.round(area / 120)));
  const nFloorStain = Math.min(20, Math.max(10, Math.round(area / 75)));
  const nProps = Math.min(14, Math.max(9, Math.round(area / 110)));

  // --- Wall graffiti ---
  let fi = 0;
  for (let n = 0; n < nGraffiti && fi < faces.length; n++, fi++) {
    const mesh = wallDecal(graffitiTexture(GRAFFITI[n % GRAFFITI.length]), 1.7, 0.9);
    placeOnFace(mesh, faces[fi], TILE, 1.5 + (Math.random() - 0.5) * 0.7);
    group.add(mesh);
  }
  // --- Wall stains (blood / water) ---
  for (let n = 0; n < nWallStain && fi < faces.length; n++, fi++) {
    const mesh = wallDecal(stainTexture(Math.random() < 0.6 ? 'blood' : 'water'), 1.2 + Math.random(), 1.6 + Math.random());
    placeOnFace(mesh, faces[fi], TILE, 1.1 + Math.random() * 1.3);
    group.add(mesh);
  }

  // --- Framed paintings (a few classic + creepy ones, hung at eye level) ---
  const nPaint = Math.min(7, Math.max(3, Math.round(area / 150)));
  const picks = shuffle(PAINTINGS.slice());
  for (let n = 0; n < nPaint && fi < faces.length; n++, fi++) {
    const spec = picks[n % picks.length];
    const g = makeFramedPainting(spec);
    placeOnFace(g, faces[fi], TILE, 1.7);
    group.add(g);
  }

  // --- Wall buttons (interactive: press E to play a sound + flash a light) ---
  const nBtn = Math.min(4, Math.max(2, Math.round(area / 240)));
  for (let n = 0; n < nBtn && fi < faces.length; n++, fi++) {
    const desc = makeWallButton(n % 2);
    placeOnFace(desc.group, faces[fi], TILE, 1.25);
    desc.x = desc.group.position.x; desc.z = desc.group.position.z;
    group.add(desc.group);
    if (interactables) interactables.push(desc);
  }

  // --- Floor stains + props on random open floor tiles ---
  const tiles = floorTiles.filter(([i, j]) => !blocked(i, j));
  shuffle(tiles);
  let ti = 0;
  const tileSpot = () => {
    const [i, j] = tiles[ti++]; const c = tileCenter(i, j);
    return { x: c.x + (Math.random() - 0.5) * 0.6, z: c.z + (Math.random() - 0.5) * 0.6 };
  };

  for (let n = 0; n < nFloorStain && ti < tiles.length; n++) {
    const s = tileSpot();
    const mesh = floorDecal(stainTexture(Math.random() < 0.55 ? 'blood' : 'water'), 1.5 + Math.random());
    mesh.position.set(s.x, 0.02, s.z);
    mesh.rotation.z = Math.random() * Math.PI;
    group.add(mesh);
  }
  for (let n = 0; n < nProps && ti < tiles.length; n++) {
    const s = tileSpot();
    const r = Math.random();
    let prop, cr; // cr = collision radius
    if (r < 0.4) { prop = makeDesk(); cr = 0.6; }
    else if (r < 0.72) { prop = makeChair(); cr = 0.32; }
    else {
      prop = makeBody(); cr = 0.55;
      const blood = floorDecal(stainTexture('blood'), 2.0); // pooled blood under the body
      blood.position.set(s.x, 0.02, s.z); group.add(blood);
    }
    prop.position.set(s.x, 0, s.z);
    prop.rotation.y = Math.random() * Math.PI * 2;
    group.add(prop);
    if (colliders) colliders.push({ x: s.x, z: s.z, r: cr }); // make it solid
  }

  // --- Interactive floor props: an old radio and a TV (solid; press E to use) ---
  const floorProps = [makeRadio(), makeTV()];
  if (area > 420) floorProps.push(Math.random() < 0.5 ? makeRadio() : makeTV()); // an extra on big mazes
  for (const desc of floorProps) {
    if (ti >= tiles.length) break;
    const s = tileSpot();
    desc.group.position.set(s.x, 0, s.z);
    desc.group.rotation.y = Math.random() * Math.PI * 2;
    desc.x = s.x; desc.z = s.z;
    group.add(desc.group);
    if (desc.solid && colliders) colliders.push({ x: s.x, z: s.z, r: desc.collideR });
    if (interactables) interactables.push(desc);
  }
}

// --- Placement helpers ---
function placeOnFace(mesh, f, TILE, height) {
  const sx = (f.i + 0.5 + f.dx * 0.5) * TILE;
  const sz = (f.j + 0.5 + f.dz * 0.5) * TILE;
  const jit = (Math.random() - 0.5) * 0.7; // slide along the wall a little
  mesh.position.set(sx + f.dx * 0.04 + (f.dx ? 0 : jit), height, sz + f.dz * 0.04 + (f.dx ? jit : 0));
  if (f.dx === 1) mesh.rotation.y = Math.PI / 2;
  else if (f.dx === -1) mesh.rotation.y = -Math.PI / 2;
  else if (f.dz === -1) mesh.rotation.y = Math.PI;
  else mesh.rotation.y = 0;
}

function decalMat(tex) {
  return new THREE.MeshStandardMaterial({
    map: tex, transparent: true, roughness: 1, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, // sit cleanly on top of the surface
  });
}
function wallDecal(tex, w, h) { return new THREE.Mesh(new THREE.PlaneGeometry(w, h), decalMat(tex)); }
function floorDecal(tex, size) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), decalMat(tex));
  m.rotation.x = -Math.PI / 2;
  return m;
}

// --- Props ---
function makeDesk() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b5230, roughness: 0.85 });
  const legMat = new THREE.MeshStandardMaterial({ color: 0x3a2c18, roughness: 0.9 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 0.7), wood); top.position.y = 0.72; g.add(top);
  for (const sx of [-0.55, 0.55]) for (const sz of [-0.28, 0.28]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.72, 0.07), legMat);
    leg.position.set(sx, 0.36, sz); g.add(leg);
  }
  return g;
}
function makeChair() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x4a4a52, roughness: 0.85 });
  const legMat = new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.9 });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.42), mat); seat.position.y = 0.45; g.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.06), mat); back.position.set(0, 0.7, -0.18); g.add(back);
  for (const sx of [-0.17, 0.17]) for (const sz of [-0.17, 0.17]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.05), legMat);
    leg.position.set(sx, 0.22, sz); g.add(leg);
  }
  return g;
}
function makeBody() {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0x9a7a5a, roughness: 0.95 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x33323a, roughness: 0.97 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.7, 4, 8), cloth);
  torso.rotation.z = Math.PI / 2; torso.position.set(0, 0.22, 0); g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), skin);
  head.position.set(0.58, 0.18, 0.02); g.add(head);
  for (const sz of [-0.12, 0.12]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.5, 4, 6), cloth);
    leg.rotation.z = Math.PI / 2; leg.position.set(-0.6, 0.12, sz); g.add(leg);
  }
  return g;
}

// --- Procedural textures ---
function graffitiTexture(text) {
  const w = 320, h = 140;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.translate(w / 2, h / 2);
  x.rotate((Math.random() - 0.5) * 0.1);
  x.fillStyle = Math.random() < 0.6 ? 'rgba(122,14,14,0.92)' : 'rgba(22,20,18,0.9)';
  let fs = 64;
  const setFont = () => { x.font = `900 ${fs}px "Trebuchet MS", system-ui, sans-serif`; };
  setFont();
  while (x.measureText(text).width > w - 26 && fs > 14) { fs -= 2; setFont(); }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 1, 2);
  x.globalAlpha = 0.5; x.fillText(text, -2, -1); x.globalAlpha = 1; // scrawl double-stroke
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function stainTexture(kind) {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  const base = kind === 'blood' ? [104, 9, 9] : [28, 48, 44];
  for (let k = 0; k < 6; k++) {
    const gx = s / 2 + (Math.random() - 0.5) * s * 0.5, gy = s / 2 + (Math.random() - 0.5) * s * 0.5;
    const r = s * (0.16 + Math.random() * 0.22), a = 0.45 + Math.random() * 0.35;
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    g.addColorStop(0, `rgba(${base[0]},${base[1]},${base[2]},${a})`);
    g.addColorStop(1, `rgba(${base[0]},${base[1]},${base[2]},0)`);
    x.fillStyle = g; x.beginPath(); x.arc(gx, gy, r, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
