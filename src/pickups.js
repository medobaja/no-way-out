// pickups.js — world pickups. For Step 7: medkits that heal a player who walks
// over them. (Keycards/fuses for puzzles come in Step 8.) Medkits respawn after
// a delay so they're easy to test; stage-based placement comes later.
import * as THREE from 'three';

const HEAL = 45;       // health restored per kit
const RANGE = 1.6;     // pickup radius (metres)
const RESPAWN = 15;    // seconds before a used kit reappears (for testing)

class Medkit {
  constructor(scene, position) {
    this.scene = scene;
    this.active = true;
    this._respawn = 0;
    this._bob = Math.random() * Math.PI * 2;

    this.group = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.6 });
    const red = new THREE.MeshStandardMaterial({ color: 0xcc2222, emissive: 0x5a0000, emissiveIntensity: 0.7, roughness: 0.5 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.26, 0.4), white);
    base.position.y = 0.2; this.group.add(base);
    const cv = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.26), red); cv.position.y = 0.34; this.group.add(cv);
    const ch = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.1), red); ch.position.y = 0.34; this.group.add(ch);
    this.group.position.set(position.x, 0, position.z);
    scene.add(this.group);
  }

  update(dt) {
    if (this.active) {
      this._bob += dt * 2;
      this.group.position.y = 0.1 + Math.sin(this._bob) * 0.08; // bob
      this.group.rotation.y += dt * 1.2;                         // slow spin
    } else {
      this._respawn -= dt;
      if (this._respawn <= 0) this._show();
    }
  }

  collect() { this.active = false; this.group.visible = false; this._respawn = RESPAWN; }
  _show() { this.active = true; this.group.visible = true; }
  reset() { this._show(); this._respawn = 0; }
}

export class MedkitManager {
  constructor(ctx) { this.ctx = ctx; this.medkits = []; } // ctx = { scene, audio }

  spawn(positions) {
    for (const p of positions) this.medkits.push(new Medkit(this.ctx.scene, p));
  }

  get activeCount() { return this.medkits.filter((m) => m.active).length; }
  get total() { return this.medkits.length; }

  reset() { for (const m of this.medkits) m.reset(); }

  // Remove all medkits (used when rebuilding the level for a new stage).
  clear() {
    for (const m of this.medkits) this.ctx.scene.remove(m.group);
    this.medkits = [];
  }

  update(dt, players) {
    for (const mk of this.medkits) {
      mk.update(dt);
      if (!mk.active) continue;
      for (const p of players) {
        if (p.downed || p.health >= p.maxHealth) continue;
        const d = Math.hypot(p.body.position.x - mk.group.position.x, p.body.position.z - mk.group.position.z);
        if (d <= RANGE) {
          p.heal(HEAL);
          mk.collect();
          this.ctx.audio?.heal?.(); // health pickup sound
          break;
        }
      }
    }
  }
}
