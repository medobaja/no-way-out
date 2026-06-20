// objectives.js — the per-stage puzzle that gates the exit. For now: collect a
// keycard, or collect all the fuses scattered through the maze. Completing the
// objective unlocks the exit. Provides hint text for the on-screen prompt.
import * as THREE from 'three';

const PICKUP_RANGE = 1.7;

function makeKeycard() {
  return new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.48, 0.05),
    new THREE.MeshStandardMaterial({ color: 0xffd24d, emissive: 0xb88a10, emissiveIntensity: 1.2, roughness: 0.4 })
  );
}
function makeFuse() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 0.42, 10),
    new THREE.MeshStandardMaterial({ color: 0x66ccff, emissive: 0x1a6aa0, emissiveIntensity: 1.1, roughness: 0.4 })
  );
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.06, 10),
    new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.6 })
  );
  cap.position.y = 0.24;
  g.add(body, cap);
  return g;
}

class Collectible {
  constructor(scene, mesh, position) {
    this.scene = scene;
    this.mesh = mesh;
    this.collected = false;
    this._bob = Math.random() * Math.PI * 2;
    mesh.position.set(position.x, 1.0, position.z);
    scene.add(mesh);
  }
  update(dt, players) {
    if (this.collected) return false;
    this._bob += dt * 2;
    this.mesh.position.y = 1.0 + Math.sin(this._bob) * 0.12;
    this.mesh.rotation.y += dt * 1.5;
    for (const p of players) {
      if (p.downed) continue;
      const d = Math.hypot(p.body.position.x - this.mesh.position.x, p.body.position.z - this.mesh.position.z);
      if (d < PICKUP_RANGE) {
        this.collected = true;
        this.scene.remove(this.mesh);
        return true; // newly collected this frame
      }
    }
    return false;
  }
  dispose() { if (!this.collected) this.scene.remove(this.mesh); }
}

// def = { objective: 'keycard' | 'fuses' | 'none', fuses?: n }
export function createObjective(def, ctx) {
  const { level, scene, audio } = ctx;
  const type = def.objective || 'none';
  const items = [];
  let total = 0, collected = 0;

  if (type === 'keycard') {
    total = 1;
    items.push(new Collectible(scene, makeKeycard(), level.randomFloorPoint()));
  } else if (type === 'fuses') {
    total = def.fuses || 3;
    for (let i = 0; i < total; i++) items.push(new Collectible(scene, makeFuse(), level.randomFloorPoint()));
  }

  return {
    update(dt, players) {
      for (const it of items) if (it.update(dt, players)) { collected++; audio?.pickup?.(); }
    },
    get complete() { return collected >= total; },
    hintText() {
      if (collected >= total) return type === 'none' ? 'Reach the exit' : 'Exit unlocked — escape!';
      if (type === 'keycard') return 'Find the keycard to unlock the exit';
      if (type === 'fuses') return `Collect the fuses to unlock the exit  ${collected}/${total}`;
      return 'Reach the exit';
    },
    dispose() { for (const it of items) it.dispose(); },
  };
}
