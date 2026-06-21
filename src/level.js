// level.js — a data-driven maze level (Backrooms style). It generates a grid of
// identical rooms connected by doorways (randomized DFS → always fully
// connected, plus extra doorways for loops), builds the floor/ceiling/walls,
// and exposes grid-based collision that scales to any size.
//
// Grid: grid[j][i] === 1 is a wall tile, 0 is floor. World x = i*TILE, z = j*TILE.
import * as THREE from 'three';
import { addDecorations } from './decorations.js';

const TILE = 2;        // metres per tile
const WALL_H = 4.5;    // wall + ceiling height (enclosed, but tall enough for a double jump)
const ROOM = 8;        // floor tiles across each room (16 m) — big, wide Level-0 halls
const STEP = ROOM + 1; // room + 1 wall tile between rooms

const randInt = (n) => Math.floor(Math.random() * n);

// Per-stage surface theme. 'default' = the yellow Level-0 look; 'pool' = the
// cream-tiled "Poolrooms" with round columns + shallow green water. Texture
// makers are function declarations (hoisted), so referencing them here is fine.
const THEMES = {
  default: { wall: makeWallpaperTexture, floor: makeCarpetTexture, ceil: makeCeilingTexture,
             panelLit: 0xfff4d6, wallRough: 1, floorRough: 1, ceilRough: 1, pool: false },
  pool:    { wall: makePoolWallTexture, floor: makePoolFloorTexture, ceil: makePoolCeilingTexture,
             panelLit: 0xeaf6ff, wallRough: 0.55, floorRough: 0.5, ceilRough: 0.7, pool: true },
};

export function createLevel({ roomsX = 6, roomsZ = 6, dark = false, theme = 'default' } = {}) {
  const T = THEMES[theme] || THEMES.default;
  const pool = T.pool;
  // Big, wide open rooms in a grid that grows with the stage (3x3 up to 5x5).
  // Walls + pillars are instanced (one draw call each) and short fog hides far
  // distance, so even the large grids stay smooth across 3 split-screen views.
  const ROOMS_X = Math.max(3, Math.min(5, roomsX - 3));
  const ROOMS_Z = Math.max(3, Math.min(5, roomsZ - 3));
  const cols = ROOMS_X * STEP + 1;
  const rows = ROOMS_Z * STEP + 1;
  const grid = Array.from({ length: rows }, () => new Array(cols).fill(1)); // start solid

  const roomOrigin = (rx, rz) => ({ i: 1 + rx * STEP, j: 1 + rz * STEP });

  // Carve out the room interiors.
  for (let rz = 0; rz < ROOMS_Z; rz++) {
    for (let rx = 0; rx < ROOMS_X; rx++) {
      const o = roomOrigin(rx, rz);
      for (let dj = 0; dj < ROOM; dj++)
        for (let di = 0; di < ROOM; di++) grid[o.j + dj][o.i + di] = 0;
    }
  }

  // Open a WIDE doorway between room (rx,rz) and its neighbour — most of the
  // shared wall, leaving a 1-tile post at each end. Big open passages, not tight
  // doors, so connected rooms blend into one another (the spacious Level-0 feel).
  const carveWideDoor = (rx, rz, dx, dz) => {
    const o = roomOrigin(rx, rz);
    if (dx === 1)       for (let d = 1; d < ROOM - 1; d++) grid[o.j + d][o.i + ROOM] = 0;
    else if (dx === -1) for (let d = 1; d < ROOM - 1; d++) grid[o.j + d][o.i - 1] = 0;
    else if (dz === 1)  for (let d = 1; d < ROOM - 1; d++) grid[o.j + ROOM][o.i + d] = 0;
    else                for (let d = 1; d < ROOM - 1; d++) grid[o.j - 1][o.i + d] = 0;
  };

  // Randomized DFS over rooms → a connected spanning tree of doorways.
  const visited = Array.from({ length: ROOMS_Z }, () => new Array(ROOMS_X).fill(false));
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const stack = [[0, 0]];
  visited[0][0] = true;
  while (stack.length) {
    const [rx, rz] = stack[stack.length - 1];
    const nbrs = [];
    for (const [dx, dz] of dirs) {
      const nx = rx + dx, nz = rz + dz;
      if (nx >= 0 && nx < ROOMS_X && nz >= 0 && nz < ROOMS_Z && !visited[nz][nx]) nbrs.push([nx, nz, dx, dz]);
    }
    if (!nbrs.length) { stack.pop(); continue; }
    const [nx, nz, dx, dz] = nbrs[randInt(nbrs.length)];
    carveWideDoor(rx, rz, dx, dz);
    visited[nz][nx] = true;
    stack.push([nx, nz]);
  }
  // A few extra openings → loops/short-cuts. Kept modest so some full walls
  // remain between rooms — that's what keeps the open space disorienting.
  for (let k = 0; k < Math.floor(ROOMS_X * ROOMS_Z * 0.35); k++) {
    const rx = randInt(ROOMS_X), rz = randInt(ROOMS_Z);
    const [dx, dz] = dirs[randInt(4)];
    const nx = rx + dx, nz = rz + dz;
    if (nx >= 0 && nx < ROOMS_X && nz >= 0 && nz < ROOMS_Z) carveWideDoor(rx, rz, dx, dz);
  }

  // --- Square pillars: a regular grid inside every room → the columned, open
  //     Level-0 look. Each pillar is just an isolated solid tile (it renders as a
  //     floor-to-ceiling square column and collides like any other wall). ---
  const exitI = roomOrigin(0, 0).i + 1, exitJ = roomOrigin(0, 0).j + 1;
  const spawnRoomX = Math.floor(ROOMS_X / 2), spawnRoomZ = Math.floor(ROOMS_Z / 2);
  const pillarOffs = [];
  for (let a = 1; a < ROOM; a += 3) pillarOffs.push(a); // ROOM=8 → [1, 4, 7] (3×3 grid per room)
  const pillarSet = new Set(); // freestanding-column tiles (j*cols+i) — round columns in the pool theme
  for (let rz = 0; rz < ROOMS_Z; rz++) {
    for (let rx = 0; rx < ROOMS_X; rx++) {
      if (rx === spawnRoomX && rz === spawnRoomZ) continue; // keep the spawn room open + clear
      const o = roomOrigin(rx, rz);
      for (const di of pillarOffs) for (const dj of pillarOffs) {
        const i = o.i + di, j = o.j + dj;
        if (Math.abs(i - exitI) <= 1 && Math.abs(j - exitJ) <= 1) continue; // keep the exit clear
        grid[j][i] = 1;
        pillarSet.add(j * cols + i);
      }
    }
  }

  const isWall = (i, j) => (i < 0 || i >= cols || j < 0 || j >= rows) ? true : grid[j][i] === 1;

  // --- Geometry ---
  const group = new THREE.Group();
  const worldW = cols * TILE, worldD = rows * TILE;

  const floorTex = T.floor(); floorTex.repeat.set(cols, rows);
  const ceilTex = T.ceil(); ceilTex.repeat.set(cols, rows);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldD),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: T.floorRough }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(worldW / 2, 0, worldD / 2);
  group.add(floor);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldD),
    new THREE.MeshStandardMaterial({ map: ceilTex, roughness: T.ceilRough }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(worldW / 2, WALL_H, worldD / 2);
  group.add(ceiling);

  // Wall tiles in ONE InstancedMesh — a single draw call, still raycastable. In
  // the pool theme the freestanding pillar tiles are pulled OUT and drawn as round
  // columns instead; everything else (perimeter + maze walls) stays boxed. The
  // collision grid is unchanged, so columns block + stop shots exactly as before.
  const wallTex = T.wall();
  const wallTiles = [], columnTiles = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (grid[j][i] !== 1) continue;
    if (pool && pillarSet.has(j * cols + i)) columnTiles.push([i, j]);
    else wallTiles.push([i, j]);
  }
  const walls = new THREE.InstancedMesh(
    new THREE.BoxGeometry(TILE, WALL_H, TILE),
    new THREE.MeshStandardMaterial({ map: wallTex, roughness: T.wallRough }),
    wallTiles.length
  );
  const dummy = new THREE.Object3D();
  wallTiles.forEach(([i, j], idx) => {
    dummy.position.set((i + 0.5) * TILE, WALL_H / 2, (j + 0.5) * TILE);
    dummy.updateMatrix();
    walls.setMatrixAt(idx, dummy.matrix);
  });
  walls.instanceMatrix.needsUpdate = true;
  walls.computeBoundingSphere(); // so raycasts/culling have correct bounds
  group.add(walls);

  // Round tiled columns (pool theme): one InstancedMesh of cylinders at the pillar
  // tiles. Radius < tile so they sit inside their square collider. Shootable too.
  let columns = null;
  if (pool && columnTiles.length) {
    const colTex = wallTex.clone(); colTex.repeat.set(2, 1); colTex.needsUpdate = true; // wrap tiles around
    columns = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.8, 0.8, WALL_H, 16),
      new THREE.MeshStandardMaterial({ map: colTex, roughness: T.wallRough }),
      columnTiles.length
    );
    columnTiles.forEach(([i, j], idx) => {
      dummy.position.set((i + 0.5) * TILE, WALL_H / 2, (j + 0.5) * TILE);
      dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      columns.setMatrixAt(idx, dummy.matrix);
    });
    columns.instanceMatrix.needsUpdate = true;
    columns.computeBoundingSphere();
    group.add(columns);
  }

  // Shallow greenish water across the whole floor (pool theme): a single
  // translucent, slightly-glossy plane just above the floor — ankle-deep and
  // purely cosmetic (collision/movement ignore it). You see the tiled floor
  // tinted green through it. depthWrite off so it blends over feet/floor cleanly.
  let water = null;
  if (pool) {
    const waterTex = makeWaterTexture(); waterTex.repeat.set(cols * 0.5, rows * 0.5);
    water = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldD),
      new THREE.MeshStandardMaterial({
        map: waterTex, color: 0x4fae90, transparent: true, opacity: 0.6,
        roughness: 0.16, metalness: 0.35, depthWrite: false,
      }));
    water.rotation.x = -Math.PI / 2;
    water.position.set(worldW / 2, 0.12, worldD / 2); // ~ankle height
    water.renderOrder = 1; // after the opaque floor
    group.add(water);
  }

  // Solid props (bodies/desks/chairs) register a circular collider here so the
  // player + monsters can't walk through them. Filled by addDecorations().
  const propColliders = [];

  // Props are SOLID BOXES you can stand on: each collider is an oriented box
  // { x, z, hx, hz, top, rot }. SUPPORT_STEP is how far below a box top still
  // counts as landing on it (catches a fast fall without tunneling).
  const SUPPORT_STEP = 0.55;

  // Push a circle (px,pz,r) out of one oriented box, or null if no overlap.
  function pushOutBox(px, pz, r, b) {
    const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
    const dx = px - b.x, dz = pz - b.z;
    let lx = cs * dx + sn * dz, lz = -sn * dx + cs * dz; // world -> box-local
    const qx = Math.max(-b.hx, Math.min(lx, b.hx));
    const qz = Math.max(-b.hz, Math.min(lz, b.hz));
    const ox = lx - qx, oz = lz - qz, d2 = ox * ox + oz * oz;
    if (d2 >= r * r) return null;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); lx = qx + (ox / d) * r; lz = qz + (oz / d) * r; }
    else { // centre inside — push out the shallow face
      if (b.hx - Math.abs(lx) < b.hz - Math.abs(lz)) lx = (lx >= 0 ? 1 : -1) * (b.hx + r);
      else lz = (lz >= 0 ? 1 : -1) * (b.hz + r);
    }
    return { x: b.x + cs * lx - sn * lz, z: b.z + sn * lx + cs * lz }; // box-local -> world
  }

  // --- Collision: push a circle (x,z,r) whose feet are at feetY out of wall tiles
  //     AND any prop box whose TOP is above the feet (so you can walk on top). ---
  function collide(x, z, r, feetY = 0) {
    for (let iter = 0; iter < 3; iter++) {
      const ci = Math.floor(x / TILE), cj = Math.floor(z / TILE);
      let moved = false;
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (let i = ci - 1; i <= ci + 1; i++) {
          if (!isWall(i, j)) continue;
          const minX = i * TILE, maxX = (i + 1) * TILE;
          const minZ = j * TILE, maxZ = (j + 1) * TILE;
          const closeX = Math.max(minX, Math.min(x, maxX));
          const closeZ = Math.max(minZ, Math.min(z, maxZ));
          const dx = x - closeX, dz = z - closeZ;
          const d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2), push = r - d;
            x += (dx / d) * push; z += (dz / d) * push;
          } else { // centre inside the tile — push out the shallow axis
            const mx = (minX + maxX) / 2, mz = (minZ + maxZ) / 2;
            const ox = (TILE / 2 + r) - Math.abs(x - mx);
            const oz = (TILE / 2 + r) - Math.abs(z - mz);
            if (ox < oz) x += (x < mx ? -ox : ox); else z += (z < mz ? -oz : oz);
          }
          moved = true;
        }
      }
      // Prop boxes only block the SIDES when the feet are below the top (otherwise
      // you're standing on it and can walk freely across the surface).
      for (let k = 0; k < propColliders.length; k++) {
        const b = propColliders[k];
        if (feetY >= b.top - 0.05) continue;
        const res = pushOutBox(x, z, r, b);
        if (res) { x = res.x; z = res.z; moved = true; }
      }
      if (!moved) break;
    }
    return { x, z };
  }

  // Height of the surface under a circle at (x,z) with feet at feetY: the top of
  // the tallest prop box it overlaps (and is standing on/above), else 0 (floor).
  function groundHeightAt(x, z, r, feetY = 0) {
    let h = 0;
    for (let k = 0; k < propColliders.length; k++) {
      const b = propColliders[k];
      if (b.top <= h || feetY < b.top - SUPPORT_STEP) continue;
      const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
      const dx = x - b.x, dz = z - b.z;
      const lx = cs * dx + sn * dz, lz = -sn * dx + cs * dz;
      const ox = lx - Math.max(-b.hx, Math.min(lx, b.hx));
      const oz = lz - Math.max(-b.hz, Math.min(lz, b.hz));
      if (ox * ox + oz * oz < r * r) h = b.top;
    }
    return h;
  }

  // Clear horizontal line of sight between two points? Walks the maze grid from a
  // to b and returns false if any wall tile lies between — O(cells), zero
  // allocation, and far cheaper than raycasting the wall InstancedMesh.
  function losClear(ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const dist = Math.hypot(dx, dz);
    const steps = Math.ceil(dist / (TILE * 0.45));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      if (isWall(Math.floor((ax + dx * t) / TILE), Math.floor((az + dz * t) / TILE))) return false;
    }
    return true;
  }

  // --- Spawn helpers ---
  const tileCenter = (i, j) => ({ x: (i + 0.5) * TILE, z: (j + 0.5) * TILE });

  // --- Ceiling fluorescent panels in a regular grid across the whole ceiling
  //     (the receding rows in the reference). One InstancedMesh = one draw call;
  //     a few are "dead" (dark). The scene ambient does the actual lighting, so
  //     we stay within the "few real-time lights" budget. ---
  const panelCells = [];
  // Start at 4 (not 2): with ROOM=8/STEP=9 a step-3 grid from 2 lands exactly on
  // the pillar columns, so panels would all be culled. Phase 4 falls on the open
  // floor lanes between pillars instead.
  for (let j = 4; j < rows; j += 3) for (let i = 4; i < cols; i += 3) {
    if (grid[j][i] === 0) panelCells.push([i, j]); // only over open floor
  }
  const panelGeo = new THREE.PlaneGeometry(1.7, 0.7);
  const panelMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const panels = new THREE.InstancedMesh(panelGeo, panelMat, panelCells.length);
  const pDummy = new THREE.Object3D();
  const litColor = new THREE.Color(T.panelLit), deadColor = new THREE.Color(0x39392f);
  const litChance = dark ? 0.12 : 0.84; // dark stages: most panels are dead/off
  panelCells.forEach(([i, j], idx) => {
    const ctr = tileCenter(i, j);
    pDummy.position.set(ctr.x, WALL_H - 0.06, ctr.z);
    pDummy.rotation.set(-Math.PI / 2, 0, 0); // face down into the room
    pDummy.updateMatrix();
    panels.setMatrixAt(idx, pDummy.matrix);
    panels.setColorAt(idx, Math.random() < litChance ? litColor : deadColor);
  });
  panels.instanceMatrix.needsUpdate = true;
  if (panels.instanceColor) panels.instanceColor.needsUpdate = true;
  panels.computeBoundingSphere();
  group.add(panels);

  const cRoom = roomOrigin(Math.floor(ROOMS_X / 2), Math.floor(ROOMS_Z / 2));
  const spawnPoints = [
    tileCenter(cRoom.i, cRoom.j),
    tileCenter(cRoom.i + ROOM - 1, cRoom.j),
    tileCenter(cRoom.i + Math.floor(ROOM / 2), cRoom.j + ROOM - 1),
  ];

  // --- Exit: a glowing doorway in the far corner room (0,0). Starts LOCKED
  //     (red) until the stage objective is solved, then turns green. ---
  const eRoom = roomOrigin(0, 0);
  const exitPoint = tileCenter(eRoom.i + 1, eRoom.j + 1);
  const exitMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 2.4, 0.3),
    new THREE.MeshStandardMaterial({ emissiveIntensity: 1.3, roughness: 0.4 })
  );
  exitMesh.position.set(exitPoint.x, 1.2, exitPoint.z);
  group.add(exitMesh);
  const exitLight = new THREE.PointLight(0xffffff, 1.6, 9);
  exitLight.position.set(exitPoint.x, 1.9, exitPoint.z);
  group.add(exitLight);
  function setExitLocked(locked) {
    exitMesh.material.color.setHex(locked ? 0xff3a3a : 0x2aff6a);
    exitMesh.material.emissive.setHex(locked ? 0xb81616 : 0x16c84a);
    exitLight.color.setHex(locked ? 0xff5a5a : 0x44ff88);
  }
  setExitLocked(true);

  const floorTiles = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) if (grid[j][i] === 0) floorTiles.push([i, j]);
  function randomFloorPoint(players = null, minDist = 8) {
    for (let t = 0; t < 24; t++) {
      const [i, j] = floorTiles[randInt(floorTiles.length)];
      const p = tileCenter(i, j);
      let ok = true;
      if (players) for (const pl of players) {
        if (Math.hypot(pl.body.position.x - p.x, pl.body.position.z - p.z) < minDist) { ok = false; break; }
      }
      if (ok) return p;
    }
    const [i, j] = floorTiles[randInt(floorTiles.length)];
    return tileCenter(i, j);
  }

  // --- Set-dressing: graffiti, stains, props (decorative) + interactive props ---
  const interactables = [];
  const corpses = []; // invisible per-corpse hit colliders (main.js wires the damage targets)
  addDecorations({ group, TILE, WALL_H, cols, rows, isWall, tileCenter, floorTiles, spawnPoints, exitPoint, colliders: propColliders, interactables, corpses });

  return {
    group, collide, groundHeightAt, losClear, randomFloorPoint, spawnPoints, exitPoint, setExitLocked, interactables, corpses,
    solids: columns ? [floor, ceiling, walls, columns] : [floor, ceiling, walls],
    bounds: { minX: 0, maxX: worldW, minZ: 0, maxZ: worldD },
    ceilingY: WALL_H,
  };
}

// Wrap a finished canvas as a tiling sRGB texture.
function canvasTex(c) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// --- Backrooms Level 0 surface textures (procedural canvas — no asset files) ---

// Mono-yellow damp wallpaper: faint vertical tonal banding, a subtle repeating
// arch motif, grime blotches, and a darker baseboard along the bottom. Maps once
// per wall tile (full height), so the baseboard lines up at the floor.
function makeWallpaperTexture() {
  const w = 160, h = 360;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = '#b39a44'; x.fillRect(0, 0, w, h);                 // base yellow
  for (let i = 0; i < w; i += 4) {                                  // vertical banding
    x.fillStyle = (i % 8 === 0) ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.03)';
    x.fillRect(i, 0, 2, h);
  }
  const cols = 4, period = w / cols;                               // subtle arch motif
  x.strokeStyle = 'rgba(92,76,28,0.32)'; x.lineWidth = 2;
  for (let cx = period / 2; cx < w + 1; cx += period) {
    for (let cy = 44; cy < h - 60; cy += 72) {
      x.beginPath(); x.arc(cx, cy, period * 0.3, Math.PI, 0); x.stroke();
      x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx, cy + 30); x.stroke();
    }
  }
  for (let k = 0; k < 16; k++) {                                    // grime blotches
    const gx = Math.random() * w, gy = Math.random() * (h - 30), r = 4 + Math.random() * 13;
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    g.addColorStop(0, 'rgba(42,33,10,0.10)'); g.addColorStop(1, 'rgba(42,33,10,0)');
    x.fillStyle = g; x.beginPath(); x.arc(gx, gy, r, 0, Math.PI * 2); x.fill();
  }
  const bb = h * 0.08;                                              // darker baseboard
  x.fillStyle = '#6e5c28'; x.fillRect(0, h - bb, w, bb);
  x.fillStyle = 'rgba(255,255,255,0.10)'; x.fillRect(0, h - bb, w, 2);
  return canvasTex(c);
}

// Worn tan/yellow low-pile carpet: fine speckle + a few faint damp patches.
function makeCarpetTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#8f7d3a'; x.fillRect(0, 0, s, s);
  const img = x.getImageData(0, 0, s, s), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 32;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 0.6));
  }
  x.putImageData(img, 0, 0);
  for (let k = 0; k < 5; k++) {
    const gx = Math.random() * s, gy = Math.random() * s, r = 14 + Math.random() * 20;
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    g.addColorStop(0, 'rgba(28,24,10,0.15)'); g.addColorStop(1, 'rgba(28,24,10,0)');
    x.fillStyle = g; x.beginPath(); x.arc(gx, gy, r, 0, Math.PI * 2); x.fill();
  }
  return canvasTex(c);
}

// Cream drop-ceiling tile: faint stains + a recessed groove border (the grid).
function makeCeilingTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#d7d2be'; x.fillRect(0, 0, s, s);
  for (let k = 0; k < 4; k++) {
    const gx = Math.random() * s, gy = Math.random() * s, r = 10 + Math.random() * 16;
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    g.addColorStop(0, 'rgba(120,100,50,0.10)'); g.addColorStop(1, 'rgba(120,100,50,0)');
    x.fillStyle = g; x.beginPath(); x.arc(gx, gy, r, 0, Math.PI * 2); x.fill();
  }
  x.strokeStyle = 'rgba(58,54,38,0.55)'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, s - 3, s - 3);
  x.strokeStyle = 'rgba(255,255,255,0.22)'; x.lineWidth = 1; x.strokeRect(3.2, 3.2, s - 6.4, s - 6.4);
  return canvasTex(c);
}

// --- Poolrooms (Level 2) surface textures: cream/white square tiles, a dark-green
//     wainscot band, cool drop-ceiling, and a soft mottled water surface. ---

// Wall: ~0.5 m cream square tiles with grey grout + a dark-green tiled band along
// the bottom (the signature poolrooms wainscot) and a thin accent stripe above it.
// Maps once per wall tile (full height), so the band lines up at the floor.
function makePoolWallTexture() {
  const w = 160, h = 360;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  const cols = 4, rowsT = 9, tw = w / cols, th = h / rowsT; // ~0.5 m square tiles on a 2 m × 4.5 m face
  const bandTop = h - th * 2;                                // dark-green wainscot = bottom 2 tile rows
  for (let r = 0; r < rowsT; r++) for (let col = 0; col < cols; col++) {
    const inBand = r * th >= bandTop - 0.5;
    const base = inBand ? [44, 74, 58] : [226, 224, 210];
    const v = (Math.random() - 0.5) * 14;
    x.fillStyle = `rgb(${base[0] + v | 0},${base[1] + v | 0},${base[2] + v | 0})`;
    x.fillRect(col * tw, r * th, tw, th);
  }
  x.fillStyle = '#3a5e4c'; x.fillRect(0, bandTop - th, w, 3);  // thin accent stripe above the band
  x.strokeStyle = 'rgba(120,124,112,0.6)'; x.lineWidth = 2;    // grout grid
  for (let col = 0; col <= cols; col++) { x.beginPath(); x.moveTo(col * tw, 0); x.lineTo(col * tw, h); x.stroke(); }
  for (let r = 0; r <= rowsT; r++) { x.beginPath(); x.moveTo(0, r * th); x.lineTo(w, r * th); x.stroke(); }
  for (let k = 0; k < 10; k++) {                               // faint damp stains (above the band)
    const gx = Math.random() * w, gy = Math.random() * bandTop, r = 5 + Math.random() * 14;
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    g.addColorStop(0, 'rgba(90,110,96,0.10)'); g.addColorStop(1, 'rgba(90,110,96,0)');
    x.fillStyle = g; x.beginPath(); x.arc(gx, gy, r, 0, Math.PI * 2); x.fill();
  }
  return canvasTex(c);
}

// Pool-bottom: pale blue-cream ~0.5 m tiles with grout, seen tinted green through
// the shallow water. Maps once per 2 m floor tile.
function makePoolFloorTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  const n = 4, t = s / n;
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) {
    const v = (Math.random() - 0.5) * 16;
    x.fillStyle = `rgb(${214 + v | 0},${224 + v | 0},${214 + v | 0})`;
    x.fillRect(col * t, r * t, t, t);
  }
  x.strokeStyle = 'rgba(120,134,122,0.55)'; x.lineWidth = 2;
  for (let k = 0; k <= n; k++) {
    x.beginPath(); x.moveTo(k * t, 0); x.lineTo(k * t, s); x.stroke();
    x.beginPath(); x.moveTo(0, k * t); x.lineTo(s, k * t); x.stroke();
  }
  for (let k = 0; k < 4; k++) {
    const gx = Math.random() * s, gy = Math.random() * s, r = 12 + Math.random() * 18;
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    g.addColorStop(0, 'rgba(70,120,98,0.12)'); g.addColorStop(1, 'rgba(70,120,98,0)');
    x.fillStyle = g; x.beginPath(); x.arc(gx, gy, r, 0, Math.PI * 2); x.fill();
  }
  return canvasTex(c);
}

// Cool white-grey drop-ceiling panel with a recessed groove border (the grid).
function makePoolCeilingTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#dfe3dd'; x.fillRect(0, 0, s, s);
  for (let k = 0; k < 4; k++) {
    const gx = Math.random() * s, gy = Math.random() * s, r = 10 + Math.random() * 16;
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    g.addColorStop(0, 'rgba(80,96,90,0.08)'); g.addColorStop(1, 'rgba(80,96,90,0)');
    x.fillStyle = g; x.beginPath(); x.arc(gx, gy, r, 0, Math.PI * 2); x.fill();
  }
  x.strokeStyle = 'rgba(70,80,74,0.5)'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, s - 3, s - 3);
  x.strokeStyle = 'rgba(255,255,255,0.3)'; x.lineWidth = 1; x.strokeRect(3.2, 3.2, s - 6.4, s - 6.4);
  return canvasTex(c);
}

// Shallow-water surface: soft minty mottling with a few brighter caustic streaks,
// tiled large. The water material tints + makes it translucent over this map.
function makeWaterTexture() {
  const s = 256, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#bfe6d6'; x.fillRect(0, 0, s, s);
  for (let k = 0; k < 26; k++) {
    const gx = Math.random() * s, gy = Math.random() * s, r = 18 + Math.random() * 48;
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    const dark = Math.random() < 0.5;
    g.addColorStop(0, dark ? 'rgba(60,120,100,0.20)' : 'rgba(220,245,236,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.beginPath(); x.arc(gx, gy, r, 0, Math.PI * 2); x.fill();
  }
  x.strokeStyle = 'rgba(235,250,244,0.22)'; x.lineWidth = 2; // bright reflection streaks
  for (let k = 0; k < 5; k++) {
    const yy = Math.random() * s;
    x.beginPath(); x.moveTo(0, yy);
    x.bezierCurveTo(s * 0.3, yy - 12, s * 0.6, yy + 12, s, yy + (Math.random() - 0.5) * 20);
    x.stroke();
  }
  return canvasTex(c);
}
