// decorations.js — scatters Backrooms set-dressing through a level: hand-scrawled
// marker/blood graffiti, blood/water stains, framed paintings, exposed wall pipes,
// and furniture/clutter (desks, office chairs, filing cabinets, boxes, barrels,
// papers, slumped bodies). All procedural (canvas textures + primitives), all
// parented to the level's group so they're disposed with it. Solid props register
// a circular collider; flat clutter (papers) you can walk over.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeWallButton, makeRadio, makeTV, makeFramedPainting, PAINTINGS } from './interactables.js';

// Hand-scrawled wall messages. `smiley` adds a creepy face, `arrow` a daubed
// arrow ('right' | 'back'). Mixed marker + blood styling is chosen per-decal.
const GRAFFITI = [
  { t: 'HELP' }, { t: 'HELP US' }, { t: 'LET US OUT' },
  { t: 'DO YOU TRUST ME?', smiley: true },
  { t: 'NO REASON TO BE SCARED', smiley: true },
  { t: 'IT SEES YOU' }, { t: "DON'T LOOK BACK" }, { t: "IT'S BEHIND YOU" },
  { t: 'NO WAY OUT' }, { t: 'WE NEVER LEFT' }, { t: 'THERE IS NO EXIT' },
  { t: 'TURN BACK', arrow: 'back' }, { t: 'THIS WAY', arrow: 'right' },
  { t: 'HERE', arrow: 'right' }, { t: 'KEEP GOING', arrow: 'right' },
  { t: 'RUN', arrow: 'right' }, { t: 'STAY QUIET' }, { t: 'THEY HEAR YOU' },
  { t: "IT WASN'T HUMAN" }, { t: 'TRUST NO ONE', smiley: true }, { t: 'WHY WONT IT END' },
  { t: 'SO HUNGRY', tally: true }, { t: 'DAY 47', tally: true }, { t: 'I STILL SEE IT' },
];

// ctx = { group, TILE, WALL_H, cols, rows, isWall, tileCenter, floorTiles, spawnPoints, exitPoint }
export function addDecorations(ctx) {
  const { group, TILE, cols, rows, isWall, tileCenter, floorTiles, spawnPoints, exitPoint, colliders, interactables, corpses } = ctx;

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
  const nProps = Math.min(12, Math.max(9, Math.round(area / 110)));

  // --- Framed paintings — MANY, at eye level, spread WIDELY across the maze. We
  // pick spread-out wall faces FIRST and remove them from the pool, so the rest of
  // the set-dressing fills in AROUND them and the gallery never clusters. ---
  // LOTS — as many as run smoothly (each is a shared image texture, so it stays light).
  const nPaint = Math.min(26, Math.max(14, Math.round(area / 52)));
  const picks = shuffle(PAINTINGS.slice());
  const faceCenter = (f) => ({ x: (f.i + 0.5 + f.dx * 0.5) * TILE, z: (f.j + 0.5 + f.dz * 0.5) * TILE });
  const hung = [];
  for (let pass = 0; pass < 2 && hung.length < nPaint; pass++) {
    const minD = pass === 0 ? 6 : 0; // pass 1 spreads them out; pass 2 fills any shortfall
    for (let k = 0; k < faces.length && hung.length < nPaint; k++) {
      const ctr = faceCenter(faces[k]);
      if (minD && hung.some((q) => Math.hypot(q.x - ctr.x, q.z - ctr.z) < minD)) continue;
      const g = makeFramedPainting(picks[hung.length % picks.length]);
      placeOnFace(g, faces[k], TILE, 1.62 + Math.random() * 0.16); // eye level
      group.add(g);
      hung.push(ctr);
      faces.splice(k, 1); k--; // consume this face so nothing else reuses it
    }
  }

  // --- Wall graffiti ---
  let fi = 0;
  const gmsgs = shuffle(GRAFFITI.slice());
  for (let n = 0; n < nGraffiti && fi < faces.length; n++, fi++) {
    const sc = 0.82 + Math.random() * 0.42; // different "hands" wrote different sizes
    const mesh = wallDecal(graffitiTexture(gmsgs[n % gmsgs.length]), 1.7 * sc, 0.85 * sc);
    placeOnFace(mesh, faces[fi], TILE, 1.5 + (Math.random() - 0.5) * 0.7);
    group.add(mesh);
  }
  // --- Wall stains (blood / water; the wall variant streaks downward) ---
  for (let n = 0; n < nWallStain && fi < faces.length; n++, fi++) {
    const mesh = wallDecal(stainTexture(Math.random() < 0.6 ? 'blood' : 'water', true), 1.2 + Math.random(), 1.6 + Math.random());
    placeOnFace(mesh, faces[fi], TILE, 1.1 + Math.random() * 1.3);
    group.add(mesh);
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

  // --- Exposed wall pipes (Backrooms infrastructure; flush, no collision) ---
  const nPipe = Math.min(5, Math.max(2, Math.round(area / 180)));
  for (let n = 0; n < nPipe && fi < faces.length; n++, fi++) {
    const pipe = bake(makePipe());
    placeOnFace(pipe, faces[fi], TILE, 1.3);
    group.add(pipe);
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
    const p = pickProp();
    if (p.body) { // pooled blood under a corpse
      const blood = floorDecal(stainTexture('blood'), 2.0);
      blood.position.set(s.x, 0.02, s.z); group.add(blood);
    }
    p.g.position.set(s.x, 0, s.z);
    p.g.rotation.y = Math.random() * Math.PI * 2;
    if (p.body && corpses) { // an invisible collider so shooting the corpse reacts (matches its orientation)
      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.55, 0.75),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
      );
      hit.position.set(s.x, 0.28, s.z);
      hit.rotation.y = p.g.rotation.y;
      group.add(hit);
      corpses.push(hit);
    }
    let box = p.box;
    if (p.kind === 'barrel' && Math.random() < 0.3) { // knocked onto its side
      p.g.rotation.z = Math.PI / 2; p.g.position.y = 0.27;
      box = { hx: 0.43, hz: 0.28, top: 0.5 }; // lying down: longer footprint, lower top
    } else { // nothing sits perfectly plumb in an abandoned room
      p.g.rotation.x = (Math.random() - 0.5) * 0.06;
      p.g.rotation.z = (Math.random() - 0.5) * 0.06;
    }
    group.add(p.g);
    if (colliders && box) colliders.push({ x: s.x, z: s.z, hx: box.hx, hz: box.hz, top: box.top, rot: p.g.rotation.y }); // solid + standable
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
    if (desc.box && colliders) colliders.push({ x: s.x, z: s.z, hx: desc.box.hx, hz: desc.box.hz, top: desc.box.top, rot: desc.group.rotation.y });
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

// --- Props (each picks fresh materials so disposeLevel can free them safely) ---
// Nudge an 0xRRGGBB colour per-instance so repeated props don't look identical.
function jitterColor(base, amt) {
  const cl = (v) => Math.max(0, Math.min(255, v | 0));
  const r = cl((base >> 16 & 255) + (Math.random() * 2 - 1) * amt);
  const g = cl((base >> 8 & 255) + (Math.random() * 2 - 1) * amt);
  const b = cl((base & 255) + (Math.random() * 2 - 1) * amt);
  return (r << 16) | (g << 8) | b;
}

// Bake a prop's many sub-meshes down to one mesh PER MATERIAL — a big draw-call
// win across the 3 split-screen views (a 10-mesh desk becomes ~3 draws). Geometry
// is cloned into the prop's local space and merged; the per-instance materials are
// reused, so disposeLevel still frees geometry + materials correctly.
function bake(src) {
  src.updateMatrixWorld(true);
  const byMat = new Map();
  src.traverse((o) => {
    if (!o.isMesh) return;
    let geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);          // src sits at the origin, so world == local
    if (geo.index) { const ng = geo.toNonIndexed(); geo.dispose(); geo = ng; } // uniform for merge
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(geo);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of byMat) {
    const merged = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    geos.forEach((g) => { if (g !== merged) g.dispose(); });
    if (merged) out.add(new THREE.Mesh(merged, mat));
  }
  return out;
}

// Weighted prop picker — variety so rooms feel less same-y. Each solid prop carries
// an oriented-box collider { hx, hz, top } where `top` is the standable surface.
function pickProp() {
  const r = Math.random();
  if (r < 0.18) return { g: bake(makeDesk()),    kind: 'desk',    box: { hx: 0.66, hz: 0.35, top: 0.77 } };
  if (r < 0.34) return { g: bake(makeChair()),   kind: 'chair',   box: { hx: 0.24, hz: 0.24, top: 0.55 } };
  if (r < 0.48) return { g: bake(makeCabinet()), kind: 'cabinet', box: { hx: 0.26, hz: 0.31, top: 1.0 } };
  if (r < 0.62) return { g: bake(makeBoxes()),   kind: 'boxes',   box: { hx: 0.27, hz: 0.27, top: 0.72 } };
  if (r < 0.73) return { g: bake(makeBarrel()),  kind: 'barrel',  box: { hx: 0.28, hz: 0.28, top: 0.87 } };
  if (r < 0.85) return { g: bake(makeClutter()), kind: 'clutter', box: null }; // flat trash — walk over it
  return { g: bake(makeBody()), kind: 'body', body: true, box: { hx: 0.45, hz: 0.28, top: 0.3 } }; // ~15% corpse
}

function makeDesk() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: jitterColor(0x6b5230, 24), roughness: 0.82, metalness: 0.04 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x33271a, roughness: 0.88 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xb8b8c0, roughness: 0.4, metalness: 0.7 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.05, 0.72), wood); top.position.y = 0.745; g.add(top);
  const lip = new THREE.Mesh(new THREE.BoxGeometry(1.33, 0.04, 0.70), dark); lip.position.y = 0.71; g.add(lip);
  const ped = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.64, 0.64), wood); ped.position.set(0.42, 0.37, 0); g.add(ped);
  for (const dy of [0.55, 0.36]) { // drawers + handles
    const dr = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.02), dark); dr.position.set(0.42, dy, 0.33); g.add(dr);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.02), metal); h.position.set(0.42, dy, 0.345); g.add(h);
  }
  for (const sz of [-0.3, 0.3]) { // legs on the open side
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.7, 0.06), dark); leg.position.set(-0.58, 0.35, sz); g.add(leg);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.025), wood); back.position.set(-0.15, 0.42, -0.33); g.add(back);
  return g;
}
function makeChair() { // a worn office swivel chair
  const g = new THREE.Group();
  const fabric = new THREE.MeshStandardMaterial({ color: jitterColor(0x3a3a46, 18), roughness: 0.92 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x303038, roughness: 0.5, metalness: 0.6 });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.46), fabric); seat.position.y = 0.5; g.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.54, 0.08), fabric); back.position.set(0, 0.8, -0.2); back.rotation.x = -0.12; g.add(back);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.4, 10), metal); post.position.y = 0.28; g.add(post);
  for (let a = 0; a < 5; a++) { // 5-spoke star base
    const ang = (a / 5) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.06), metal);
    leg.position.set(Math.cos(ang) * 0.13, 0.06, Math.sin(ang) * 0.13); leg.rotation.y = -ang; g.add(leg);
  }
  return g;
}
function makeCabinet() { // grey metal filing cabinet
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: jitterColor(0x6a6a74, 16), roughness: 0.55, metalness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2c2c33, roughness: 0.6, metalness: 0.4 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.0, 0.6), metal); body.position.y = 0.5; g.add(body);
  for (let d = 0; d < 3; d++) {
    const y = 0.24 + d * 0.3;
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.26, 0.02), metal); face.position.set(0, y, 0.305); g.add(face);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.03), dark); handle.position.set(0, y + 0.07, 0.32); g.add(handle);
  }
  return g;
}
function makeBoxes() { // a stack of cardboard boxes
  const g = new THREE.Group();
  const card = () => new THREE.MeshStandardMaterial({ color: jitterColor(0xa07c4a, 22), roughness: 0.96 });
  const tapeMat = new THREE.MeshStandardMaterial({ color: 0x6b5436, roughness: 0.9 });
  const n = 2 + Math.floor(Math.random() * 2);
  let y = 0;
  for (let i = 0; i < n; i++) {
    const sz = 0.52 - i * 0.09 + Math.random() * 0.06;
    const hgt = 0.32 + Math.random() * 0.1;
    const b = new THREE.Mesh(new THREE.BoxGeometry(sz, hgt, sz), card());
    b.position.set((Math.random() - 0.5) * 0.12, y + hgt / 2, (Math.random() - 0.5) * 0.12);
    b.rotation.y = (Math.random() - 0.5) * 0.5; g.add(b);
    const tape = new THREE.Mesh(new THREE.BoxGeometry(sz + 0.004, 0.04, 0.07), tapeMat);
    tape.position.set(b.position.x, y + hgt - 0.005, b.position.z); tape.rotation.y = b.rotation.y; g.add(tape);
    y += hgt;
  }
  return g;
}
function makeBarrel() { // a steel drum (rusty or blue)
  const g = new THREE.Group();
  const rust = Math.random() < 0.5;
  const mat = new THREE.MeshStandardMaterial({ color: rust ? jitterColor(0x6e4a30, 20) : jitterColor(0x35586a, 22), roughness: rust ? 0.95 : 0.6, metalness: rust ? 0.2 : 0.5 });
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.7, metalness: 0.4 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.86, 14), mat); body.position.y = 0.43; g.add(body);
  for (const y of [0.18, 0.68]) { const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.04, 14), ringMat); ring.position.y = y; g.add(ring); }
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 14), ringMat); top.position.y = 0.865; g.add(top);
  return g;
}
function makeClutter() { // scattered papers + a crumpled ball (flat, no collision)
  const g = new THREE.Group();
  const paper = new THREE.MeshStandardMaterial({ color: jitterColor(0xcfc8b4, 14), roughness: 1, side: THREE.DoubleSide });
  const n = 3 + Math.floor(Math.random() * 4);
  for (let i = 0; i < n; i++) {
    const pp = new THREE.Mesh(new THREE.PlaneGeometry(0.22 + Math.random() * 0.12, 0.3 + Math.random() * 0.1), paper);
    pp.rotation.x = -Math.PI / 2; pp.rotation.z = Math.random() * Math.PI;
    pp.position.set((Math.random() - 0.5) * 0.7, 0.012 + i * 0.003, (Math.random() - 0.5) * 0.7);
    g.add(pp);
  }
  const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.06, 0), paper);
  ball.position.set((Math.random() - 0.5) * 0.4, 0.06, (Math.random() - 0.5) * 0.4); g.add(ball);
  return g;
}
export function makeBody() { // a slumped corpse — also reused by the corpse-ambusher disguise
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0x8f6f52, roughness: 0.95 });
  const cloth = new THREE.MeshStandardMaterial({ color: jitterColor(0x2c2b34, 12), roughness: 0.97 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.7, 4, 8), cloth);
  torso.rotation.z = Math.PI / 2; torso.position.set(0, 0.2, 0); g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), skin);
  head.position.set(0.58, 0.17, 0.02); g.add(head);
  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.42, 4, 6), cloth); // outflung arm
  arm.rotation.z = Math.PI / 2.6; arm.position.set(0.18, 0.12, 0.26); g.add(arm);
  for (const sz of [-0.12, 0.12]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.5, 4, 6), cloth);
    leg.rotation.z = Math.PI / 2; leg.position.set(-0.6, 0.11, sz); g.add(leg);
  }
  return g;
}
function makePipe() { // exposed vertical wall pipe (centred at local y=0 for placeOnFace)
  const g = new THREE.Group();
  const rust = Math.random() < 0.45;
  const mat = new THREE.MeshStandardMaterial({ color: rust ? jitterColor(0x6e4a32, 18) : jitterColor(0x8a8780, 16), roughness: rust ? 0.9 : 0.45, metalness: rust ? 0.2 : 0.75 });
  const brMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.7, metalness: 0.4 });
  const len = 2.0 + Math.random() * 0.6;
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, len, 10), mat); pipe.position.z = 0.06; g.add(pipe);
  for (const by of [-len * 0.35, len * 0.35]) { const br = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.1), brMat); br.position.set(0, by, 0.02); g.add(br); }
  for (const fy of [-len * 0.12, len * 0.2]) { const fl = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10), mat); fl.position.set(0, fy, 0.06); g.add(fl); }
  return g;
}

// --- Procedural textures ---
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function rgbStr(rgb, a) { return `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${a})`; }
const GFONT = (fs) => `900 ${fs}px "Trebuchet MS", system-ui, sans-serif`;

// Greedily word-wrap a message into the largest font that fits the wall (so long
// messages fill 2-3 lines instead of shrinking to one tiny label).
function layoutLines(x, text, maxW, maxH) {
  const words = text.split(' ');
  for (let fs = 86; fs >= 26; fs -= 4) {
    x.font = GFONT(fs);
    const lines = []; let cur = '';
    for (const word of words) {
      const test = cur ? cur + ' ' + word : word;
      if (!cur || x.measureText(test).width <= maxW) cur = test;
      else { lines.push(cur); cur = word; }
    }
    if (cur) lines.push(cur);
    if (lines.every((l) => x.measureText(l).width <= maxW) && lines.length * fs * 1.04 <= maxH) return { lines, fs };
  }
  return { lines: [text], fs: 26 };
}

// Hand-scrawled marker/blood graffiti. spec = { t, smiley?, arrow?, tally? }.
function graffitiTexture(spec) {
  const w = 384, h = 192;
  const c = makeCanvas(w, h);
  const x = c.getContext('2d');
  const blood = Math.random() < 0.55;
  const rgb = blood
    ? [118 + Math.random() * 34, 6 + Math.random() * 12, 6 + Math.random() * 10]
    : (Math.random() < 0.5 ? [18, 16, 14] : [40, 36, 30]); // black / charcoal marker
  const alt = blood ? [22, 20, 18] : [122, 14, 14];        // the "other" ink, for the odd mixed stroke

  x.save();
  x.translate(w / 2, h / 2); x.rotate((Math.random() - 0.5) * 0.08); x.translate(-w / 2, -h / 2);
  const extras = spec.smiley || spec.arrow || spec.tally;
  const { lines, fs } = layoutLines(x, spec.t, w - 44, h * (extras ? 0.58 : 0.82));
  const lineH = fs * 1.04;
  let ty = h * (extras ? 0.36 : 0.5) - (lines.length - 1) * lineH / 2;
  for (const line of lines) { scrawlText(x, line, w / 2, ty, fs, rgb, alt); ty += lineH; }

  const footY = h * 0.82;
  if (spec.smiley) creepySmiley(x, w * (spec.arrow ? 0.74 : 0.5), footY, 20 + Math.random() * 8, rgbStr(rgb, 0.9));
  if (spec.arrow) scrawlArrow(x, w * (spec.smiley ? 0.3 : 0.5), footY, 80, spec.arrow, rgbStr(rgb, 0.9));
  if (spec.tally) scrawlTally(x, w * 0.5, footY, rgbStr(rgb, 0.9));
  if (blood) bloodDrips(x, w / 2, w * 0.78, ty - lineH * 0.4, rgbStr(rgb, 0.85));
  x.restore();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; // crisp at the grazing split-screen angles
  return t;
}

// Draw text char-by-char with position/rotation/scale jitter AND per-glyph ink
// variation (lightness + alpha; the odd glyph in the "other" ink) so it reads as
// genuine hand scrawl rather than a printed label. rgb/alt are [r,g,b] triples.
function scrawlText(x, text, cx, cy, fs, rgb, alt) {
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = GFONT(fs);
  const chars = [...text];
  const widths = chars.map((ch) => x.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) * 1.03;
  let px = cx - total / 2;
  for (let i = 0; i < chars.length; i++) {
    const cw = widths[i];
    const base = (alt && Math.random() < 0.08) ? alt : rgb; // occasional mixed marker+blood glyph
    const j = (Math.random() - 0.5) * 30;                   // uneven ink density
    const col = rgbStr([base[0] + j, base[1] + j, base[2] + j], (0.62 + Math.random() * 0.38).toFixed(2));
    x.save();
    x.translate(px + cw / 2 + (Math.random() - 0.5) * fs * 0.06, cy + (Math.random() - 0.5) * fs * 0.16);
    x.rotate((Math.random() - 0.5) * 0.24);
    x.scale(0.9 + Math.random() * 0.28, 0.92 + Math.random() * 0.2);
    x.fillStyle = col;
    x.fillText(chars[i], 0, 0);
    x.globalAlpha = 0.4;
    x.fillText(chars[i], (Math.random() - 0.5) * fs * 0.06, (Math.random() - 0.5) * fs * 0.05); // hand re-trace
    x.restore();
    px += cw * 1.03;
  }
}

function bloodDrips(x, cx, spread, baseY, color) {
  const n = 2 + Math.floor(Math.random() * 4);
  for (let k = 0; k < n; k++) {
    const dx = cx + (Math.random() - 0.5) * spread;
    const len = 16 + Math.random() * 54, dw = 2 + Math.random() * 3;
    const grad = x.createLinearGradient(0, baseY, 0, baseY + len);
    grad.addColorStop(0, color); grad.addColorStop(1, 'rgba(92,6,6,0)');
    x.fillStyle = grad; x.fillRect(dx - dw / 2, baseY, dw, len);
    x.fillStyle = color; x.beginPath(); x.arc(dx, baseY + len, dw * 0.85, 0, Math.PI * 2); x.fill(); // drop at the tip
  }
}

function creepySmiley(x, cx, cy, r, color) {
  x.strokeStyle = color; x.fillStyle = color;
  x.lineWidth = Math.max(3, r * 0.14); x.lineCap = 'round';
  x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
  if (Math.random() < 0.5) { // dot eyes
    x.beginPath();
    x.arc(cx - r * 0.4, cy - r * 0.18, r * 0.11, 0, Math.PI * 2);
    x.arc(cx + r * 0.4, cy - r * 0.18, r * 0.11, 0, Math.PI * 2); x.fill();
  } else { // X eyes
    const ex = (ox) => {
      x.beginPath();
      x.moveTo(cx + ox - r * 0.13, cy - r * 0.34); x.lineTo(cx + ox + r * 0.13, cy - r * 0.06);
      x.moveTo(cx + ox + r * 0.13, cy - r * 0.34); x.lineTo(cx + ox - r * 0.13, cy - r * 0.06);
      x.stroke();
    };
    ex(-r * 0.4); ex(r * 0.4);
  }
  x.beginPath(); x.arc(cx, cy + r * 0.12, r * 0.55, 0.12 * Math.PI, 0.88 * Math.PI); x.stroke(); // grin
}

function scrawlArrow(x, cx, cy, len, dir, color) {
  x.strokeStyle = color; x.lineWidth = 9; x.lineCap = 'round'; x.lineJoin = 'round';
  const d = dir === 'back' ? -1 : 1;
  const x0 = cx - d * len / 2, x1 = cx + d * len / 2;
  x.beginPath();
  x.moveTo(x0, cy); x.lineTo(x1, cy);
  x.lineTo(x1 - d * len * 0.24, cy - len * 0.17);
  x.moveTo(x1, cy); x.lineTo(x1 - d * len * 0.24, cy + len * 0.17);
  x.stroke();
}

// Scratched day-count tally marks (groups of five, the fifth struck through).
function scrawlTally(x, cx, cy, color) {
  x.strokeStyle = color; x.lineWidth = 5; x.lineCap = 'round';
  const groups = 1 + Math.floor(Math.random() * 3);
  const start = cx - (groups * 60 - 24) / 2;
  for (let gI = 0; gI < groups; gI++) {
    const base = start + gI * 60;
    for (let s = 0; s < 4; s++) {
      x.beginPath();
      x.moveTo(base + s * 9, cy - 16); x.lineTo(base + s * 9 + (Math.random() - 0.5) * 4, cy + 16);
      x.stroke();
    }
    x.beginPath(); x.moveTo(base - 5, cy + 12); x.lineTo(base + 32, cy - 12); x.stroke(); // the strike-through fifth
  }
}
function stainTexture(kind, wall) {
  const s = wall ? 192 : 128;
  const c = makeCanvas(s, s);
  const x = c.getContext('2d');
  const base = kind === 'blood' ? [104, 9, 9] : [28, 48, 44];
  const dark = base.map((v) => v * 0.55 | 0);
  for (let k = 0; k < 6; k++) {
    const gx = s / 2 + (Math.random() - 0.5) * s * 0.5, gy = s / 2 + (Math.random() - 0.5) * s * 0.5;
    const r = s * (0.16 + Math.random() * 0.22), a = 0.45 + Math.random() * 0.35;
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    g.addColorStop(0, `rgba(${base[0]},${base[1]},${base[2]},${a})`);
    if (wall) g.addColorStop(0.7, `rgba(${dark[0]},${dark[1]},${dark[2]},${a * 0.8})`); // dried darker ring
    g.addColorStop(1, `rgba(${base[0]},${base[1]},${base[2]},0)`);
    x.fillStyle = g; x.beginPath(); x.arc(gx, gy, r, 0, Math.PI * 2); x.fill();
  }
  if (wall) { // gravity: a few thin runs streaking downward
    const n = 2 + Math.floor(Math.random() * 4);
    for (let k = 0; k < n; k++) {
      const dx = s * 0.25 + Math.random() * s * 0.5, top = s * 0.32 + Math.random() * s * 0.2;
      const len = s * 0.18 + Math.random() * s * 0.35, dw = 2 + Math.random() * 4;
      const g = x.createLinearGradient(0, top, 0, top + len);
      g.addColorStop(0, `rgba(${base[0]},${base[1]},${base[2]},${0.5 + Math.random() * 0.3})`);
      g.addColorStop(1, `rgba(${base[0]},${base[1]},${base[2]},0)`);
      x.fillStyle = g; x.fillRect(dx - dw / 2, top, dw, len);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
