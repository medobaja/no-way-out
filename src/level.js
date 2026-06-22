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
const ROOM = 10;       // floor tiles across each room (20 m) — big, wide Level-0 halls
const STEP = ROOM + 1; // room + 1 wall tile between rooms

const randInt = (n) => Math.floor(Math.random() * n);

// Max texture anisotropy (set once from the renderer in main.js) — keeps the real
// wall photo crisp at the grazing angles you get across split-screen views.
let _maxAniso = 8;
export function setMaxAnisotropy(n) { _maxAniso = Math.max(1, n | 0); }
export function getMaxAnisotropy() { return _maxAniso; } // shared with characters.js (hazmat suit photo)

// Per-stage surface theme. 'default' = the yellow Level-0 look; 'pool' = the
// cream-tiled "Poolrooms" with round columns + shallow green water. Texture
// makers are function declarations (hoisted), so referencing them here is fine.
const THEMES = {
  default: { wall: loadYellowWallTexture, floor: loadCarpetTexture, ceil: loadCeilingTexture,
             panelLit: 0xfff4d6, wallRough: 1, floorRough: 1, ceilRough: 1, pool: false,
             floorRep: 0.5, ceilRep: 0.8 }, // carpet ~4 m / ceiling tiles ~0.6 m per image (tuned)
  pool:    { wall: loadPoolWallTexture, column: makePoolWallTexture, floor: loadPoolFloorTexture, ceil: makePoolCeilingTexture,
             panelLit: 0xeaf6ff, wallRough: 0.55, floorRough: 0.5, ceilRough: 0.7, pool: true, floorRep: 0.7 }, // photo tiles on the box walls + mosaic photo floor (~2.85 m/image); columns keep the procedural texture
};

// Sub-level "zones" for the MIXED theme (Level 3). Different rooms of the one maze
// use different looks so it feels like wandering through several sub-levels. Each
// zone has its own wall/floor/ceiling textures + ceiling-light colour. The brick
// cellblock is warm + moody (dark floor), pink is soft salmon tiles, white is a
// bright clean tile tunnel.
const MIXED_ORDER = ['brick', 'pink', 'white'];
const ZONES = {
  brick: { wall: loadBrickWallTexture, floor: makeBrickFloorTexture, ceil: makeBrickCeilingTexture,
           wallRough: 0.9, floorRough: 0.95, ceilRough: 1, panelLit: 0xffae5a, litChance: 0.55 },
  pink:  { wall: loadPinkWallTexture,  floor: makePinkFloorTexture,  ceil: makePinkCeilingTexture,
           wallRough: 0.6, floorRough: 0.5, ceilRough: 0.8, panelLit: 0xffd2dc, litChance: 0.85 },
  white: { wall: loadWhiteWallTexture, floor: makeWhiteFloorTexture, ceil: makeWhiteCeilingTexture,
           wallRough: 0.55, floorRough: 0.5, ceilRough: 0.7, panelLit: 0xffffff, litChance: 0.95 },
};

export function createLevel({ roomsX = 6, roomsZ = 6, dark = false, theme = 'default' } = {}) {
  const T = THEMES[theme] || THEMES.default;
  const pool = T.pool;
  const mixed = theme === 'mixed'; // Level 3: per-zone mix of brick / pink / white looks
  // Big, wide open rooms in a grid that grows with the stage (4x4 up to 7x7) — a
  // sprawling, get-lost-in-it floor. Walls/floor/ceiling/pillars are all instanced
  // (a handful of draw calls regardless of size) and short fog hides the far maze,
  // so even the largest grids stay smooth across split-screen views.
  const ROOMS_X = Math.max(4, Math.min(7, roomsX - 2));
  const ROOMS_Z = Math.max(4, Math.min(7, roomsZ - 2));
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
  for (let a = 1; a < ROOM; a += 3) pillarOffs.push(a); // ROOM=10 → [1, 4, 7] (3×3 column grid, extra open floor toward the far wall)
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

  // --- Mixed-theme zones (Level 3): give each ROOM a sub-level look in contiguous
  //     diagonal bands, so you wander brick (near the exit corner) -> pink (middle,
  //     incl. the spawn room) -> white (far corner). zoneAt() maps any tile to its
  //     room's zone. The maze layout + collision are unchanged — only the look. ---
  const roomZone = [];
  if (mixed) {
    const span = Math.max(1, (ROOMS_X - 1) + (ROOMS_Z - 1));
    for (let rz = 0; rz < ROOMS_Z; rz++) {
      roomZone[rz] = [];
      for (let rx = 0; rx < ROOMS_X; rx++) {
        const f = (rx + rz) / span;
        roomZone[rz][rx] = f < 0.34 ? 'brick' : (f < 0.67 ? 'pink' : 'white');
      }
    }
  }
  const zoneAt = (i, j) => {
    const rx = Math.max(0, Math.min(ROOMS_X - 1, Math.floor((i - 1) / STEP)));
    const rz = Math.max(0, Math.min(ROOMS_Z - 1, Math.floor((j - 1) / STEP)));
    return roomZone[rz][rx];
  };

  // --- Geometry ---
  const group = new THREE.Group();
  const worldW = cols * TILE, worldD = rows * TILE;

  const dummy = new THREE.Object3D();
  const solids = []; // everything shots can hit (floor / ceiling / walls / columns)

  if (mixed) {
    buildMixedGeometry(); // Level 3: per-zone walls/floor/ceiling (brick / pink / white)
  } else {
    // --- Single-theme floor + ceiling (one big plane each) ---
    const floorTex = T.floor(); floorTex.repeat.set(cols * (T.floorRep || 1), rows * (T.floorRep || 1));
    const ceilTex = T.ceil(); ceilTex.repeat.set(cols * (T.ceilRep || 1), rows * (T.ceilRep || 1));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldD),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: T.floorRough }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(worldW / 2, 0, worldD / 2);
    group.add(floor); solids.push(floor);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldD),
      new THREE.MeshStandardMaterial({ map: ceilTex, roughness: T.ceilRough }));
    ceiling.rotation.x = Math.PI / 2; ceiling.position.set(worldW / 2, WALL_H, worldD / 2);
    group.add(ceiling); solids.push(ceiling);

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
    wallTiles.forEach(([i, j], idx) => {
      dummy.position.set((i + 0.5) * TILE, WALL_H / 2, (j + 0.5) * TILE);
      dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      walls.setMatrixAt(idx, dummy.matrix);
    });
    walls.instanceMatrix.needsUpdate = true;
    walls.computeBoundingSphere(); // so raycasts/culling have correct bounds
    group.add(walls); solids.push(walls);

    // Dark-green wainscot band along the bottom of the pool box walls (the poolrooms
    // signature) — the photo tiles don't carry it, so wrap each wall tile's lower ~1 m
    // in a short green box. One InstancedMesh; decorative (not in solids).
    if (pool && wallTiles.length) {
      const bandH = 1.0;
      const band = new THREE.InstancedMesh(
        new THREE.BoxGeometry(TILE + 0.05, bandH, TILE + 0.05),
        new THREE.MeshStandardMaterial({ color: 0x2c4a3a, roughness: 0.5, metalness: 0.1 }),
        wallTiles.length
      );
      wallTiles.forEach(([i, j], idx) => {
        dummy.position.set((i + 0.5) * TILE, bandH / 2, (j + 0.5) * TILE);
        dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
        band.setMatrixAt(idx, dummy.matrix);
      });
      band.instanceMatrix.needsUpdate = true; band.computeBoundingSphere(); group.add(band);
    }

    // Round tiled columns (pool theme): one InstancedMesh of cylinders at the pillar
    // tiles. Radius < tile so they sit inside their square collider. Shootable too.
    // Columns keep their own procedural tile texture (T.column) — left as they were.
    if (pool && columnTiles.length) {
      const colTex = (T.column || T.wall)(); colTex.repeat.set(2, 1); colTex.needsUpdate = true; // wrap tiles around
      const columns = new THREE.InstancedMesh(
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
      group.add(columns); solids.push(columns);
    }

    // Shallow greenish water across the whole floor (pool theme): a single
    // translucent, slightly-glossy plane just above the floor — ankle-deep and
    // purely cosmetic (collision/movement ignore it). You see the tiled floor
    // tinted green through it. depthWrite off so it blends over feet/floor cleanly.
    if (pool) {
      const waterTex = makeWaterTexture(); waterTex.repeat.set(cols * 0.5, rows * 0.5);
      const water = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldD),
        new THREE.MeshStandardMaterial({
          map: waterTex, color: 0x4fae90, transparent: true, opacity: 0.6,
          roughness: 0.16, metalness: 0.35, depthWrite: false,
        }));
      water.rotation.x = -Math.PI / 2; water.position.set(worldW / 2, 0.12, worldD / 2); // ~ankle height
      water.renderOrder = 1; // after the opaque floor
      group.add(water);
    }
  }

  // --- Mixed theme (Level 3): build per-zone walls/floor/ceiling so different
  //     parts of the maze read as different sub-levels. Each zone is a few extra
  //     instanced draw calls (still 1 call per mesh). Shared base geometries are
  //     reused across zones. The collision grid + LOS are untouched. ---
  function buildMixedGeometry() {
    const floorQuad = new THREE.PlaneGeometry(TILE, TILE); floorQuad.rotateX(-Math.PI / 2);
    const ceilQuad = new THREE.PlaneGeometry(TILE, TILE); ceilQuad.rotateX(Math.PI / 2);
    const wallBox = new THREE.BoxGeometry(TILE, WALL_H, TILE);
    for (const zk of MIXED_ORDER) {
      const Z = ZONES[zk];
      const wt = [], ft = []; // this zone's wall tiles + floor tiles
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        if (zoneAt(i, j) !== zk) continue;
        if (grid[j][i] === 1) wt.push([i, j]); else ft.push([i, j]);
      }
      if (wt.length) {
        const m = new THREE.InstancedMesh(wallBox, new THREE.MeshStandardMaterial({ map: Z.wall(), roughness: Z.wallRough }), wt.length);
        wt.forEach(([i, j], idx) => { dummy.position.set((i + 0.5) * TILE, WALL_H / 2, (j + 0.5) * TILE); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); m.setMatrixAt(idx, dummy.matrix); });
        m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); group.add(m); solids.push(m);
      }
      if (ft.length) {
        const fm = new THREE.InstancedMesh(floorQuad, new THREE.MeshStandardMaterial({ map: Z.floor(), roughness: Z.floorRough }), ft.length);
        const cm = new THREE.InstancedMesh(ceilQuad, new THREE.MeshStandardMaterial({ map: Z.ceil(), roughness: Z.ceilRough }), ft.length);
        ft.forEach(([i, j], idx) => {
          dummy.rotation.set(0, 0, 0);
          dummy.position.set((i + 0.5) * TILE, 0, (j + 0.5) * TILE); dummy.updateMatrix(); fm.setMatrixAt(idx, dummy.matrix);
          dummy.position.set((i + 0.5) * TILE, WALL_H, (j + 0.5) * TILE); dummy.updateMatrix(); cm.setMatrixAt(idx, dummy.matrix);
        });
        fm.instanceMatrix.needsUpdate = true; fm.computeBoundingSphere(); group.add(fm); solids.push(fm);
        cm.instanceMatrix.needsUpdate = true; cm.computeBoundingSphere(); group.add(cm); solids.push(cm);
      }
    }
    buildBrickBars();     // cellblock grates in the brick zone
    buildWetFloorSigns(); // a couple of wet-floor signs in the pink zone
  }

  // Cell-block bars: a sparse scatter of vertical-bar grates over brick-zone wall
  // faces that open onto a room. One InstancedMesh of thin bars (decorative; not
  // a collider, so shots + the player pass between them).
  function buildBrickBars() {
    const bars = [], dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let grates = 0;
    for (let j = 1; j < rows - 1 && grates < 14; j++) {
      for (let i = 1; i < cols - 1 && grates < 14; i++) {
        if (grid[j][i] !== 1 || zoneAt(i, j) !== 'brick' || Math.random() > 0.16) continue;
        for (const [dx, dz] of dirs) {
          if (grid[j + dz][i + dx] !== 0) continue; // face must open onto floor
          const fx = (i + 0.5) * TILE + dx * (TILE / 2 - 0.06);
          const fz = (j + 0.5) * TILE + dz * (TILE / 2 - 0.06);
          for (let b = -1.5; b <= 1.5; b += 1) { // 4 bars across the 2 m face
            bars.push([fx + (-dz) * b * 0.46, fz + dx * b * 0.46]);
          }
          grates++; break;
        }
      }
    }
    if (!bars.length) return;
    const m = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.035, 0.035, 2.6, 6),
      new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.6, metalness: 0.6 }),
      bars.length);
    bars.forEach(([x, z], idx) => { dummy.position.set(x, 1.3, z); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); m.setMatrixAt(idx, dummy.matrix); });
    m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); group.add(m);
  }

  // A couple of yellow A-frame "wet floor" signs standing in pink-zone rooms.
  function buildWetFloorSigns() {
    const spots = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) if (grid[j][i] === 0 && zoneAt(i, j) === 'pink') spots.push([i, j]);
    if (!spots.length) return;
    const mat = new THREE.MeshStandardMaterial({ color: 0xe8c020, roughness: 0.7, side: THREE.DoubleSide });
    for (let s = 0; s < Math.min(2, spots.length); s++) {
      const [i, j] = spots[randInt(spots.length)];
      const sign = new THREE.Group();
      for (const side of [-1, 1]) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.5), mat);
        panel.position.set(0, 0.3, side * 0.09); panel.rotation.x = side * 0.32; sign.add(panel);
      }
      sign.position.set((i + 0.5) * TILE, 0, (j + 0.5) * TILE);
      sign.rotation.y = Math.random() * Math.PI;
      group.add(sign);
    }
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

  // --- Navigation flow field: a multi-source breadth-first search from the player
  //     tiles that gives every open cell the next cell toward the NEAREST player.
  //     The MonsterManager recomputes it once per frame (one BFS, O(cells), reused
  //     by every monster), so monsters ROUTE THROUGH the maze (around walls, through
  //     doorways) instead of grinding straight into a wall and getting stuck. ---
  const _flowParent = new Int32Array(cols * rows);
  const _flowQueue = new Int32Array(cols * rows);
  let _flowReady = false;
  function computeFlow(players) {
    _flowParent.fill(-1);
    let head = 0, tail = 0;
    for (const p of players) {
      if (p.downed) continue;
      const ci = Math.floor(p.body.position.x / TILE), cj = Math.floor(p.body.position.z / TILE);
      if (ci < 0 || ci >= cols || cj < 0 || cj >= rows || grid[cj][ci] === 1) continue;
      const idx = cj * cols + ci;
      if (_flowParent[idx] === -1) { _flowParent[idx] = idx; _flowQueue[tail++] = idx; } // source: self-parent
    }
    while (head < tail) {
      const idx = _flowQueue[head++], ci = idx % cols, cj = (idx / cols) | 0;
      if (ci + 1 < cols && grid[cj][ci + 1] === 0 && _flowParent[idx + 1] === -1) { _flowParent[idx + 1] = idx; _flowQueue[tail++] = idx + 1; }
      if (ci - 1 >= 0   && grid[cj][ci - 1] === 0 && _flowParent[idx - 1] === -1) { _flowParent[idx - 1] = idx; _flowQueue[tail++] = idx - 1; }
      if (cj + 1 < rows && grid[cj + 1][ci] === 0 && _flowParent[idx + cols] === -1) { _flowParent[idx + cols] = idx; _flowQueue[tail++] = idx + cols; }
      if (cj - 1 >= 0   && grid[cj - 1][ci] === 0 && _flowParent[idx - cols] === -1) { _flowParent[idx - cols] = idx; _flowQueue[tail++] = idx - cols; }
    }
    _flowReady = tail > 0;
  }
  // Centre of the next cell toward the nearest player from world (x,z), or null
  // (no player, unreachable, or already in the player's cell).
  function flowWaypoint(x, z) {
    if (!_flowReady) return null;
    let ci = Math.floor(x / TILE), cj = Math.floor(z / TILE);
    if (ci < 0 || ci >= cols || cj < 0 || cj >= rows) return null;
    let idx = cj * cols + ci;
    if (grid[cj][ci] === 1) { // nudged into a wall cell → snap to a reachable open neighbour
      const cand = [idx + 1, idx - 1, idx + cols, idx - cols];
      idx = cand.find((n) => n >= 0 && n < cols * rows && grid[(n / cols) | 0][n % cols] === 0 && _flowParent[n] !== -1);
      if (idx == null) return null;
    }
    const par = _flowParent[idx];
    if (par === -1 || par === idx) return null;
    return { x: ((par % cols) + 0.5) * TILE, z: (((par / cols) | 0) + 0.5) * TILE };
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
  const _zc = new THREE.Color();
  panelCells.forEach(([i, j], idx) => {
    const ctr = tileCenter(i, j);
    pDummy.position.set(ctr.x, WALL_H - 0.06, ctr.z);
    pDummy.rotation.set(-Math.PI / 2, 0, 0); // face down into the room
    pDummy.updateMatrix();
    panels.setMatrixAt(idx, pDummy.matrix);
    let lc = litColor, chance = litChance;
    if (mixed) { const Z = ZONES[zoneAt(i, j)]; lc = _zc.setHex(Z.panelLit); chance = Z.litChance; } // each zone's own ceiling-light colour + density
    panels.setColorAt(idx, Math.random() < chance ? lc : deadColor);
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
  function randomFloorPoint(players = null, minDist = 8, maxDist = Infinity) {
    for (let t = 0; t < 24; t++) {
      const [i, j] = floorTiles[randInt(floorTiles.length)];
      const p = tileCenter(i, j);
      // Not on top of anyone (>= minDist from EVERY player), but — when a maxDist is
      // given — close to SOMEONE (<= maxDist from at least one), so survival spawns
      // ring the players instead of trickling in from across the maze.
      let ok = true, near = maxDist === Infinity;
      if (players) for (const pl of players) {
        const d = Math.hypot(pl.body.position.x - p.x, pl.body.position.z - p.z);
        if (d < minDist) { ok = false; break; }
        if (d <= maxDist) near = true;
      }
      if (ok && near) return p;
    }
    const [i, j] = floorTiles[randInt(floorTiles.length)];
    return tileCenter(i, j);
  }

  // --- Set-dressing: graffiti, stains, props (decorative) + interactive props ---
  const interactables = [];
  const corpses = []; // invisible per-corpse hit colliders (main.js wires the damage targets)
  addDecorations({ group, TILE, WALL_H, cols, rows, isWall, tileCenter, floorTiles, spawnPoints, exitPoint, colliders: propColliders, interactables, corpses });

  return {
    group, collide, groundHeightAt, losClear, computeFlow, flowWaypoint, randomFloorPoint, spawnPoints, exitPoint, setExitLocked, interactables, corpses,
    solids, water: pool, // pool theme = ankle-deep water across the floor (drives the wet-step sound)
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

// --- Backrooms Level 0 surface textures ---

// Load a REAL tiling photo for the default/yellow theme (Level 0) surfaces: sRGB,
// RepeatWrapping, mipmaps + max anisotropy (crisp at the oblique split-screen
// angles). repeatX/Y is set for the walls (per-face); the floor/ceiling repeat is
// driven by the plane size in the build, so those pass no repeat here. Only the
// default theme uses these — pool + mixed keep their own tile textures.
function loadTexture(url, repeatX, repeatY) {
  const tex = new THREE.TextureLoader().load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (repeatX != null) tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = _maxAniso;   // three clamps this to the GPU's real max
  tex.generateMipmaps = true;   // mipmaps on (default minFilter is trilinear)
  return tex;
}
// Damp-yellow Backrooms wallpaper — 1024² square; each wall face is 2 m × 4.5 m,
// so repeat (1, 2.25) tiles it as ~2 m squares (fleur pattern at the right scale,
// no stretch).
function loadYellowWallTexture() { return loadTexture('/textures/wall_yellow.jpg', 1, 2.25); }
// Damp mustard carpet + drop-ceiling tile photos (repeat set by the build → see
// floorRep/ceilRep on the default theme).
function loadCarpetTexture()  { return loadTexture('/textures/floor_carpet.jpg'); }
function loadCeilingTexture() { return loadTexture('/textures/ceiling_tiles.jpg'); }
// White/cream ceramic poolroom wall tiles — a 1024² seamless 8×8 tile grid; on the
// 2 m × 4.5 m wall face, repeat (0.5, 1.125) reads as ~0.5 m tiles, grout-aligned
// (both are multiples of 1/8) so there's no stretch or mid-tile seam. POOL WALLS
// only — the pool floor/columns/water keep their own procedural textures.
function loadPoolWallTexture() { return loadTexture('/textures/pool_wall.jpg', 0.5, 1.125); }
// Pale-cyan pool mosaic FLOOR photo (Level 2). Repeat is set by the build from the
// floor plane size (cols × rows tiles), so it passes no repeat here.
function loadPoolFloorTexture() { return loadTexture('/textures/pool_floor.jpg'); }
// Level 3 zone WALL photos. Each wall box face is 2 m × 4.5 m; keeping repeatY/repeatX
// = 2.25 maps the square photo as an undistorted square area (same trick as the
// yellow wall), with the repeat tuned so each tile/brick reads at a natural size.
function loadBrickWallTexture() { return loadTexture('/textures/brick.jpg', 0.8, 1.8); }       // ~2.5 m image → ~0.2 m bricks
function loadPinkWallTexture()  { return loadTexture('/textures/pink_tile.jpg', 0.5, 1.125); } // ~4 m image → ~0.5 m tiles
function loadWhiteWallTexture() { return loadTexture('/textures/white_tile.jpg', 1, 2.25); }   // ~2 m image → ~0.2 m tiles

// Procedural fallback (also used historically): mono-yellow damp wallpaper — faint
// vertical banding, a subtle arch motif, grime blotches, and a darker baseboard.
// Maps once per wall tile (full height) so the baseboard lines up at the floor.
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

// --- Mixed-theme (Level 3) zone textures: BRICK cellblock, PINK tiles, WHITE tiles ---

// Brick: warm red-orange running-bond brick on dark mortar (maps once per wall face).
function makeBrickWallTexture() {
  const w = 160, h = 360, c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = '#2a201a'; x.fillRect(0, 0, w, h); // dark mortar bed
  const bh = 24, bw = 52, gap = 3;
  for (let row = 0, yy = 0; yy < h; row++, yy += bh) {
    const off = (row % 2) ? -bw / 2 : 0; // running bond
    for (let xx = off; xx < w; xx += bw) {
      const r = 150 + (Math.random() * 40 - 20), g = 70 + (Math.random() * 24 - 12), b = 44 + (Math.random() * 18 - 9);
      x.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
      x.fillRect(xx + gap, yy + gap, bw - gap * 2, bh - gap * 2);
    }
  }
  for (let k = 0; k < 14; k++) { // soot/grime
    const gx = Math.random() * w, gy = Math.random() * h, rr = 6 + Math.random() * 16;
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, rr);
    g.addColorStop(0, 'rgba(10,6,4,0.18)'); g.addColorStop(1, 'rgba(10,6,4,0)');
    x.fillStyle = g; x.beginPath(); x.arc(gx, gy, rr, 0, Math.PI * 2); x.fill();
  }
  return canvasTex(c);
}

// Brick floor: dark grey speckled concrete (keeps the cellblock zone moody).
function makeBrickFloorTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#3a342e'; x.fillRect(0, 0, s, s);
  const img = x.getImageData(0, 0, s, s), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 26; d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.9; }
  x.putImageData(img, 0, 0);
  return canvasTex(c);
}

// Brick ceiling: near-black panel (the warm ceiling lights read against it).
function makeBrickCeilingTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#1d1916'; x.fillRect(0, 0, s, s);
  x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, s - 3, s - 3);
  return canvasTex(c);
}

// Pink: salmon wall tiles with grout + a maroon baseboard band (per wall face).
function makePinkWallTexture() {
  const w = 160, h = 360, c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  const cols = 4, rowsT = 9, tw = w / cols, th = h / rowsT;
  for (let r = 0; r < rowsT; r++) for (let col = 0; col < cols; col++) {
    const v = (Math.random() - 0.5) * 14;
    x.fillStyle = `rgb(${214 + v | 0},${140 + v | 0},${128 + v | 0})`;
    x.fillRect(col * tw, r * th, tw, th);
  }
  x.fillStyle = '#5a2630'; x.fillRect(0, h - th, w, th); // maroon baseboard
  x.strokeStyle = 'rgba(150,90,84,0.5)'; x.lineWidth = 2;
  for (let col = 0; col <= cols; col++) { x.beginPath(); x.moveTo(col * tw, 0); x.lineTo(col * tw, h); x.stroke(); }
  for (let r = 0; r <= rowsT; r++) { x.beginPath(); x.moveTo(0, r * th); x.lineTo(w, r * th); x.stroke(); }
  return canvasTex(c);
}

// Pink floor: large light-salmon tiles with grout.
function makePinkFloorTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  const n = 2, t = s / n;
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) {
    const v = (Math.random() - 0.5) * 12;
    x.fillStyle = `rgb(${224 + v | 0},${168 + v | 0},${156 + v | 0})`;
    x.fillRect(col * t, r * t, t, t);
  }
  x.strokeStyle = 'rgba(150,96,90,0.5)'; x.lineWidth = 3;
  for (let k = 0; k <= n; k++) { x.beginPath(); x.moveTo(k * t, 0); x.lineTo(k * t, s); x.stroke(); x.beginPath(); x.moveTo(0, k * t); x.lineTo(s, k * t); x.stroke(); }
  return canvasTex(c);
}

// Pink ceiling: light pinkish-white panel.
function makePinkCeilingTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#e6d2cc'; x.fillRect(0, 0, s, s);
  x.strokeStyle = 'rgba(150,120,116,0.4)'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, s - 3, s - 3);
  return canvasTex(c);
}

// White: bright white small wall tiles with light-grey grout (per wall face).
function makeWhiteWallTexture() {
  const w = 160, h = 360, c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  const cols = 6, rowsT = 14, tw = w / cols, th = h / rowsT;
  for (let r = 0; r < rowsT; r++) for (let col = 0; col < cols; col++) {
    const v = (Math.random() - 0.5) * 8;
    x.fillStyle = `rgb(${236 + v | 0},${240 + v | 0},${240 + v | 0})`;
    x.fillRect(col * tw, r * th, tw, th);
  }
  x.strokeStyle = 'rgba(170,180,182,0.55)'; x.lineWidth = 1.5;
  for (let col = 0; col <= cols; col++) { x.beginPath(); x.moveTo(col * tw, 0); x.lineTo(col * tw, h); x.stroke(); }
  for (let r = 0; r <= rowsT; r++) { x.beginPath(); x.moveTo(0, r * th); x.lineTo(w, r * th); x.stroke(); }
  return canvasTex(c);
}

// White floor: bright white tiles with grout.
function makeWhiteFloorTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  const n = 4, t = s / n;
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) {
    const v = (Math.random() - 0.5) * 8;
    x.fillStyle = `rgb(${230 + v | 0},${234 + v | 0},${234 + v | 0})`;
    x.fillRect(col * t, r * t, t, t);
  }
  x.strokeStyle = 'rgba(168,178,180,0.5)'; x.lineWidth = 2;
  for (let k = 0; k <= n; k++) { x.beginPath(); x.moveTo(k * t, 0); x.lineTo(k * t, s); x.stroke(); x.beginPath(); x.moveTo(0, k * t); x.lineTo(s, k * t); x.stroke(); }
  return canvasTex(c);
}

// White ceiling: bright white panel.
function makeWhiteCeilingTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  x.fillStyle = '#eef1f1'; x.fillRect(0, 0, s, s);
  x.strokeStyle = 'rgba(150,162,164,0.4)'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, s - 3, s - 3);
  return canvasTex(c);
}
