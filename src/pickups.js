// pickups.js — world pickups. For Step 7: medkits that heal a player who walks
// over them. (Keycards/fuses for puzzles come in Step 8.) Medkits respawn after
// a delay so they're easy to test; stage-based placement comes later.
import * as THREE from 'three';

const HEAL = 45;       // health restored per kit
const RANGE = 1.6;     // pickup radius (metres)
const RESPAWN = 15;    // seconds before a used kit reappears (for testing)

class Medkit {
  // Fixed world kits respawn (life = null); monster DROPS are one-shot and despawn
  // after `opts.life` seconds (like ammo drops). `opts.heal` overrides the heal amount.
  constructor(scene, position, opts = {}) {
    this.scene = scene;
    this.active = true;
    this.heal = opts.heal ?? HEAL;
    this.life = opts.life ?? null;   // null = respawning world kit; number = despawning drop
    this.dead = false;               // a finished drop, for the manager to splice out
    this._respawn = 0;
    this._age = 0;
    this._bob = Math.random() * Math.PI * 2;

    this.group = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.6 });
    const red = new THREE.MeshStandardMaterial({ color: 0xcc2222, emissive: 0x5a0000, emissiveIntensity: 0.7, roughness: 0.5 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.26, 0.4), white);
    base.position.y = 0.2; this.group.add(base);
    const cv = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.26), red); cv.position.y = 0.34; this.group.add(cv);
    const ch = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.1), red); ch.position.y = 0.34; this.group.add(ch);
    if (this.life != null) this.group.scale.setScalar(0.85); // drops a touch smaller than world kits
    this.group.position.set(position.x, 0, position.z);
    scene.add(this.group);
  }

  update(dt) {
    if (this.active) {
      this._bob += dt * 2;
      this.group.position.y = 0.1 + Math.sin(this._bob) * 0.08; // bob
      this.group.rotation.y += dt * 1.2;                         // slow spin
      if (this.life != null) { // a drop: count down its lifetime, blink near the end, then despawn
        this._age += dt;
        if (this._age >= this.life) { this.dead = true; this.group.visible = false; }
        else if (this._age >= this.life - 4) this.group.visible = Math.sin(this._age * 14) > -0.3;
      }
    } else if (this.life == null) { // world kit: respawn after a delay (drops stay gone)
      this._respawn -= dt;
      if (this._respawn <= 0) this._show();
    }
  }

  collect() {
    this.active = false; this.group.visible = false;
    if (this.life == null) this._respawn = RESPAWN; else this.dead = true; // world kit returns; a drop is gone
  }
  _show() { this.active = true; this.group.visible = true; this._age = 0; }
  reset() { this.dead = false; this._age = 0; this._respawn = 0; if (this.life == null) this._show(); }
}

// ===================== AMMO =====================
// Ammo crates restock a player's weapon RESERVES (see weapons.js addAmmo). Two
// flavours share one class:
//   • world boxes  — placed around each stage; RESPAWN after a delay so a stage
//     can never strand you (used heavily on the survival climax + boss arena).
//   • monster drops — spawned by a kill; one-shot (no respawn) and despawn after
//     a lifetime so the floor doesn't fill with crates.
const AMMO_RANGE = 1.7;       // pickup radius (metres)

// Crate geometry + materials are SHARED by every ammo box (built once, reused) —
// so spawning/expiring crates allocates nothing per-instance and there's nothing
// to dispose. Drops just scale the whole group down a touch.
const _crateGeo = new THREE.BoxGeometry(0.46, 0.28, 0.32);
const _bandGeo  = new THREE.BoxGeometry(0.48, 0.09, 0.34);
const _roundGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.13, 8);
const _oliveMat = new THREE.MeshStandardMaterial({ color: 0x5b5a2c, roughness: 0.7, metalness: 0.2 });
const _brassMat = new THREE.MeshStandardMaterial({ color: 0xcaa12a, emissive: 0x4a3700, emissiveIntensity: 0.7, roughness: 0.4, metalness: 0.5 });

class AmmoBox {
  constructor(scene, position, opts = {}) {
    this.scene = scene;
    this.active = true;
    this.amounts = opts.amounts || { pistol: 30, rifle: 90 }; // reserve rounds granted
    this.respawn = opts.respawn ?? null;  // seconds to reappear after pickup (null = one-shot)
    this.life = opts.life ?? null;        // seconds before an uncollected drop despawns (null = forever)
    this.dead = false;                    // a finished one-shot/drop, for the manager to splice out
    this._timer = 0;                      // respawn countdown
    this._age = 0;                        // time alive (for the drop lifetime)
    this._bob = Math.random() * Math.PI * 2;
    const drop = this.life != null;       // drops are a touch smaller than world boxes

    this.group = new THREE.Group();
    const crate = new THREE.Mesh(_crateGeo, _oliveMat); crate.position.y = 0.18; this.group.add(crate);
    const band = new THREE.Mesh(_bandGeo, _brassMat); band.position.y = 0.18; this.group.add(band);
    for (const dx of [-0.1, 0, 0.1]) { // a few rounds standing in the top
      const r = new THREE.Mesh(_roundGeo, _brassMat); r.position.set(dx, 0.36, 0); this.group.add(r);
    }
    if (drop) this.group.scale.setScalar(0.8); // drops are a touch smaller than world boxes
    this.group.position.set(position.x, 0, position.z);
    this._baseY = drop ? 0.06 : 0.1;
    scene.add(this.group);
  }

  update(dt) {
    if (this.active) {
      this._bob += dt * 2.2;
      this.group.position.y = this._baseY + Math.sin(this._bob) * 0.07; // bob
      this.group.rotation.y += dt * 1.1;                                // slow spin
      if (this.life != null) {
        this._age += dt;
        if (this._age >= this.life) { this.dead = true; this.group.visible = false; }      // despawn
        else if (this._age >= this.life - 4) this.group.visible = Math.sin(this._age * 14) > -0.3; // blink out
      }
    } else if (this.respawn != null) {
      this._timer -= dt;
      if (this._timer <= 0) this._show();
    }
  }

  collect() {
    this.active = false;
    this.group.visible = false;
    if (this.respawn != null) this._timer = this.respawn; // world box: come back later
    else this.dead = true;                                // drop: gone for good
  }
  _show() { this.active = true; this.group.visible = true; this._age = 0; }
  reset() { this.dead = false; this._age = 0; this._timer = 0; if (this.respawn != null) this._show(); }
}

export class AmmoManager {
  constructor(ctx) { this.ctx = ctx; this.boxes = []; } // ctx = { scene, audio }

  // Place fixed world boxes (respawning).
  spawn(positions, opts) {
    for (const p of positions) this.boxes.push(new AmmoBox(this.ctx.scene, p, opts));
  }

  // A killed monster may drop ammo. `chance` (0..1) and `amounts` vary by monster
  // type (set in main.js) so frequent crawlers drop less than the tougher kinds.
  // Drops are one-shot and despawn after a while.
  dropAt(position, chance, amounts) {
    if (Math.random() > chance) return;
    this.boxes.push(new AmmoBox(this.ctx.scene, position, { amounts, respawn: null, life: 22 }));
  }

  get activeCount() { return this.boxes.filter((b) => b.active).length; }
  get total() { return this.boxes.length; }

  // Restock world boxes; clear out leftover drops (called on stage restart).
  reset() {
    for (let i = this.boxes.length - 1; i >= 0; i--) {
      const b = this.boxes[i];
      if (b.respawn == null) { this.ctx.scene.remove(b.group); this.boxes.splice(i, 1); } // drop → remove
      else b.reset();
    }
  }

  // Remove every box (used when rebuilding the level for a new stage).
  clear() {
    for (const b of this.boxes) this.ctx.scene.remove(b.group);
    this.boxes = [];
  }

  update(dt, players) {
    for (let i = this.boxes.length - 1; i >= 0; i--) {
      const b = this.boxes[i];
      b.update(dt);
      if (b.dead) { this.ctx.scene.remove(b.group); this.boxes.splice(i, 1); continue; } // expired drop
      if (!b.active) continue;
      for (const p of players) {
        if (p.downed || !p.weapons.canTakeAmmo()) continue; // skip players already full
        const d = Math.hypot(p.body.position.x - b.group.position.x, p.body.position.z - b.group.position.z);
        if (d <= AMMO_RANGE) {
          p.weapons.addAmmo(b.amounts);
          b.collect();
          this.ctx.audio?.heal?.(); // ammo pickup uses the same sound as a health pickup (heal.mp3)
          break;
        }
      }
    }
  }
}

export class MedkitManager {
  constructor(ctx) { this.ctx = ctx; this.medkits = []; } // ctx = { scene, audio }

  spawn(positions) {
    for (const p of positions) this.medkits.push(new Medkit(this.ctx.scene, p));
  }

  get activeCount() { return this.medkits.filter((m) => m.active).length; }
  get total() { return this.medkits.length; }

  // A killed monster may drop a HEALTH pickup (one-shot, despawns — like ammo drops).
  // Heals `heal` HP and plays heal.mp3 when walked over.
  dropAt(position, heal = 28) {
    this.medkits.push(new Medkit(this.ctx.scene, position, { heal, life: 22 }));
  }

  reset() {
    for (let i = this.medkits.length - 1; i >= 0; i--) {
      const m = this.medkits[i];
      if (m.life != null) { this.ctx.scene.remove(m.group); this.medkits.splice(i, 1); } // drop → remove
      else m.reset();                                                                      // world kit → restore
    }
  }

  // Remove all medkits (used when rebuilding the level for a new stage).
  clear() {
    for (const m of this.medkits) this.ctx.scene.remove(m.group);
    this.medkits = [];
  }

  update(dt, players) {
    for (let i = this.medkits.length - 1; i >= 0; i--) {
      const mk = this.medkits[i];
      mk.update(dt);
      if (mk.dead) { this.ctx.scene.remove(mk.group); this.medkits.splice(i, 1); continue; } // expired drop
      if (!mk.active) continue;
      for (const p of players) {
        if (p.downed || p.health >= p.maxHealth) continue;
        const d = Math.hypot(p.body.position.x - mk.group.position.x, p.body.position.z - mk.group.position.z);
        if (d <= RANGE) {
          p.heal(mk.heal);
          mk.collect();
          this.ctx.audio?.heal?.(); // health pickup sound (heal.mp3)
          break;
        }
      }
    }
  }
}
