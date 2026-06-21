// monsterutil.js — shared helpers for the monsters: bake a detailed model down to
// one mesh per material (cheap to render across 3 split-screen views), build a
// limb segment between two points, and test whether any living player can see a
// position (view cone + line of sight) for the lurk/ambush behaviour.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Merge a built model's sub-meshes into one mesh PER MATERIAL. The original
// material objects are reused, so material-level animation (emissive flicker /
// hit-flash) keeps working on the baked result.
export function bakeByMaterial(src) {
  src.updateMatrixWorld(true);
  const byMat = new Map();
  src.traverse((o) => {
    if (!o.isMesh) return;
    let geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    if (geo.index) { const ng = geo.toNonIndexed(); geo.dispose(); geo = ng; }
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

// A capsule limb between two points a,b (both {x,y,z}). Used for jointed legs/arms.
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
export function segment(a, b, r, mat) {
  _dir.set(b.x - a.x, b.y - a.y, b.z - a.z);
  const len = _dir.length() || 0.01;
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 4, 6), mat);
  m.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  m.quaternion.setFromUnitVectors(_up, _dir.multiplyScalar(1 / len));
  return m;
}

// Free a monster's GPU resources (baked geometry was created per-instance).
export function disposeGroup(group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => m.dispose()); }
  });
}

// Is `pos` seen by ANY living player — inside their view cone AND with a clear
// grid line of sight (no wall tile between)? Shared by the Stalker and the ambush
// behaviour. Uses level.losClear (cheap) instead of raycasting the wall mesh.
const _cp = new THREE.Vector3(), _cd = new THREE.Vector3(), _tm = new THREE.Vector3();
export function seenByAny(pos, players, level, range, coneCos) {
  for (const p of players) {
    if (p.downed) continue;
    p.camera.getWorldPosition(_cp);
    p.camera.getWorldDirection(_cd);
    _tm.set(pos.x, 1.4, pos.z).sub(_cp);
    const dist = _tm.length();
    if (dist > range || dist < 0.001) continue;
    _tm.multiplyScalar(1 / dist);
    if (_tm.dot(_cd) < coneCos) continue;                 // outside the view cone — off-screen
    if (level.losClear(_cp.x, _cp.z, pos.x, pos.z)) return true; // no wall between
  }
  return false;
}

// Move `group` toward (tx,tz) at `speed`, facing the target, and SLIDE along walls
// when blocked so monsters path around obstacles instead of grinding in place.
// flankSign (±1, fixed per monster) picks a consistent slide side.
export function moveTowardSliding(group, level, radius, tx, tz, speed, dt, flankSign) {
  const pos = group.position;
  let dx = tx - pos.x, dz = tz - pos.z;
  const d = Math.hypot(dx, dz);
  if (d <= 0.001) return;
  dx /= d; dz /= d;
  const sx = pos.x, sz = pos.z;
  pos.x += dx * speed * dt; pos.z += dz * speed * dt;
  group.rotation.y = Math.atan2(-dx, -dz);
  let c = level.collide(pos.x, pos.z, radius); pos.x = c.x; pos.z = c.z;
  // Barely moved => a wall is in the way: nudge perpendicular and re-collide.
  // (Tight 0.2 threshold so a partially-successful step doesn't cause crab-drift.)
  if (Math.hypot(pos.x - sx, pos.z - sz) < speed * dt * 0.2) {
    pos.x += -dz * flankSign * speed * dt; pos.z += dx * flankSign * speed * dt;
    c = level.collide(pos.x, pos.z, radius); pos.x = c.x; pos.z = c.z;
  }
}

// World point a hunting monster should move toward: the player directly only when
// CLOSE and in clear sight, otherwise the next flow-field waypoint that routes
// around walls / through doorways toward the nearest player. Far direct chases get
// the monster's body stuck on pillar edges that a thin line-of-sight check misses,
// so beyond ~4 m we always follow the flow field (cell path = whole body stays
// clear). Falls back to the player position when the level has no flow field (the
// open boss arena, where LOS is always clear anyway).
export function pathTarget(level, pos, px, pz) {
  const near = Math.hypot(px - pos.x, pz - pos.z) <= 4;
  if (near && (!level.losClear || level.losClear(pos.x, pos.z, px, pz))) return { x: px, z: pz };
  const wp = level.flowWaypoint && level.flowWaypoint(pos.x, pos.z);
  return wp || { x: px, z: pz };
}
