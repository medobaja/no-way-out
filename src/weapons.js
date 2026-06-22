// weapons.js — the weapon system: weapon definitions, a per-player weapon
// controller (firing, fire-rate, swap between two weapons), and hit effects
// (a spark on walls, a blood burst on players/targets, plus a tracer).
//
// Every player carries the SAME two weapons: a pistol and a rifle, switched
// with the bumper / Q. Ammo is LIMITED: each weapon has a magazine + a reserve.
// You fire from the magazine, reload from the reserve, and must reload when the
// mag runs dry. The reserve is refilled by ammo pickups + monster drops (it is
// NOT infinite). See addAmmo()/resetAmmo() and pickups.js for the supply side.
import * as THREE from 'three';

export const WEAPONS = {
  // magSize    — rounds the magazine holds (pistol 20, rifle 80)
  // startReserve — reserve rounds you spawn / start each stage with
  // maxReserve — cap the reserve can be topped up to via pickups
  // reloadTime — seconds a reload takes (can't fire mid-reload)
  pistol: { name: 'Pistol', damage: 25, range: 60, pellets: 1, spread: 0.0,   cooldown: 0.30,
            magSize: 20, startReserve: 60,  maxReserve: 160, reloadTime: 1.1 },
  rifle:  { name: 'Rifle',  damage: 18, range: 80, pellets: 1, spread: 0.006, cooldown: 0.11,
            magSize: 80, startReserve: 160, maxReserve: 400, reloadTime: 1.6 },
};
const HEADSHOT_MULT = 2; // a shot in a target's head zone does double damage
const TRACER_UP = new THREE.Vector3(0, 1, 0); // for orienting the laser-bolt cylinder

const DEFAULT_LOADOUT = ['pistol', 'rifle'];
const AIM_SPREAD_MULT = 0.25; // aiming down sights tightens the cone to a quarter

// Soft white round texture, tinted per use (yellow spark / red blood).
function makeSoftTexture() {
  const s = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Spawns and ages short-lived visual effects (sparks, blood, tracers).
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this._tex = makeSoftTexture();
  }

  // Yellow glowing spark — used when a shot hits a wall.
  spark(point) {
    const material = new THREE.SpriteMaterial({
      map: this._tex, color: 0xffd27f,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(point);
    sprite.scale.setScalar(0.45);
    this.scene.add(sprite);
    this.items.push({ obj: sprite, age: 0, life: 0.12, kind: 'spark' });
  }

  // Red splatter burst — used when a shot hits a player or target.
  blood(point) {
    const drops = 7;
    for (let i = 0; i < drops; i++) {
      const dark = i % 3 === 0;
      const material = new THREE.SpriteMaterial({
        map: this._tex, color: dark ? 0x6e0d0d : 0xc01b1b,
        transparent: true, depthWrite: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.copy(point);
      const scale = 0.12 + Math.random() * 0.13;
      sprite.scale.setScalar(scale);
      this.scene.add(sprite);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 3,
        Math.random() * 2.4 + 0.4,
        (Math.random() - 0.5) * 3
      );
      this.items.push({ obj: sprite, age: 0, life: 0.4 + Math.random() * 0.25, kind: 'blood', vel });
    }
  }

  // Glowing ember + ash burst — the boss's death throes. Embers glow and arc up
  // (additive), ash drifts down and settles. `n` scales the burst; spread sets the
  // spawn radius. Reuses the aged-item pool so it cleans itself up.
  embers(point, n = 60, spread = 1.8) {
    for (let i = 0; i < n; i++) {
      const ash = i % 3 === 0;
      const material = new THREE.SpriteMaterial({
        map: this._tex,
        color: ash ? 0x3b332c : (Math.random() < 0.5 ? 0xff7a1e : 0xffd35a),
        transparent: true, depthWrite: false,
        blending: ash ? THREE.NormalBlending : THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.copy(point).add(new THREE.Vector3((Math.random() - 0.5) * spread, Math.random() * 4, (Math.random() - 0.5) * spread));
      sprite.scale.setScalar(ash ? 0.1 + Math.random() * 0.12 : 0.16 + Math.random() * 0.22);
      this.scene.add(sprite);
      const vel = new THREE.Vector3((Math.random() - 0.5) * 4, ash ? Math.random() * 0.8 : Math.random() * 3.4 + 1.4, (Math.random() - 0.5) * 4);
      this.items.push({ obj: sprite, age: 0, life: (ash ? 1.7 : 1.0) + Math.random() * 0.9, kind: ash ? 'ash' : 'ember', vel, flick: Math.random() * 6.28 });
    }
  }

  tracer(from, to, opts = {}) {
    const { color = 0xfff0b0, laser = false } = opts;
    if (laser) {
      // A glowing colored laser BOLT that streaks from the muzzle to the impact.
      const dir = to.clone().sub(from);
      const dist = dir.length() || 0.01;
      dir.divideScalar(dist);
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8, 1),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      bolt.quaternion.setFromUnitVectors(TRACER_UP, dir);
      bolt.position.copy(from);
      this.scene.add(bolt);
      this.items.push({ obj: bolt, age: 0, life: Math.min(0.45, dist / 110 + 0.02), kind: 'bolt', dir, speed: 110, traveled: 0, maxTravel: dist });
      // a quick muzzle flash in the same colour
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._tex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      flash.position.copy(from); flash.scale.setScalar(0.32); this.scene.add(flash);
      this.items.push({ obj: flash, age: 0, life: 0.06, kind: 'spark' });
      return;
    }
    const geometry = new THREE.BufferGeometry().setFromPoints([from, to]);
    const material = new THREE.LineBasicMaterial({ color, transparent: true, depthWrite: false });
    const line = new THREE.Line(geometry, material);
    this.scene.add(line);
    this.items.push({ obj: line, age: 0, life: 0.06, kind: 'tracer' });
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const t = it.age / it.life;
      if (t >= 1) {
        this.scene.remove(it.obj);
        it.obj.material.dispose();
        if (it.obj.geometry) it.obj.geometry.dispose();
        this.items.splice(i, 1);
        continue;
      }
      it.obj.material.opacity = 1 - t;
      if (it.kind === 'spark') {
        it.obj.scale.setScalar(0.45 * (1 - 0.4 * t));
      } else if (it.kind === 'blood') {
        it.vel.y -= 9 * dt;                       // gravity pulls the drops down
        it.obj.position.addScaledVector(it.vel, dt);
      } else if (it.kind === 'bolt') {            // laser bolt streaks to the impact
        const d = Math.min(it.speed * dt, it.maxTravel - it.traveled);
        it.obj.position.addScaledVector(it.dir, d);
        it.traveled += d;
        it.obj.material.opacity = 0.95;           // stay bright; it vanishes at life end
      } else if (it.kind === 'ember') {           // boss death: rises, glows, flickers
        it.vel.y -= 2.4 * dt;                     // light gravity → arc up then fall
        it.obj.position.addScaledVector(it.vel, dt);
        it.obj.material.opacity = (1 - t) * (0.65 + 0.35 * Math.sin(it.age * 28 + it.flick));
      } else if (it.kind === 'ash') {             // boss death: drifts down, settles
        it.vel.y -= 1.0 * dt; it.vel.x *= (1 - 0.6 * dt); it.vel.z *= (1 - 0.6 * dt);
        it.obj.position.addScaledVector(it.vel, dt);
        it.obj.material.opacity = (1 - t) * 0.55;
      }
    }
  }
}

// One per player: tracks the two weapons, swapping, and fire-rate.
export class WeaponController {
  constructor(loadout = DEFAULT_LOADOUT, startKey = null) {
    this.loadout = loadout.filter((k) => WEAPONS[k]);
    if (this.loadout.length === 0) this.loadout = ['pistol'];
    const si = startKey ? this.loadout.indexOf(startKey) : -1;
    this.index = si >= 0 ? si : 0; // which weapon in the loadout starts equipped
    this.cooldown = 0;         // seconds until we can fire again
    this._swapPrev = false;
    this._reloadPrev = false;

    // --- Limited ammo: per-weapon { mag, reserve }, plus a reload-in-progress. ---
    this.ammo = {};            // filled by resetAmmo()
    this.reloading = false;    // true while a reload is in progress (can't fire)
    this.reloadTimer = 0;      // seconds left on the current reload
    this._reloadKey = null;    // which weapon is being reloaded (so a swap can cancel it)
    this.resetAmmo();          // start mags full, reserves at each weapon's startReserve

    this._origin = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._from = new THREE.Vector3();
    this._end = new THREE.Vector3();
  }

  get currentKey() { return this.loadout[this.index]; }
  get current() { return WEAPONS[this.currentKey]; }

  // owner = the Player firing (so we can skip their own body).
  // combat = { raycaster, hittables, effects, audio }
  update(dt, input, owner, combat) {
    if (owner.downed) return; // can't shoot while downed
    this.cooldown = Math.max(0, this.cooldown - dt);

    // Swap to the next weapon on a fresh bumper/Q press (cancels any reload).
    if (input.swap && !this._swapPrev) {
      this.index = (this.index + 1) % this.loadout.length;
      this._cancelReload();
      combat.audio?.swap();
    }
    this._swapPrev = input.swap;

    // Advance an in-progress reload; finish it when the timer runs out.
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) this._finishReload();
    }

    // Manual reload on a fresh press (R / X button).
    const reloadPressed = input.reload && !this._reloadPrev;
    this._reloadPrev = !!input.reload;
    if (reloadPressed) this._startReload(combat);

    const key = this.currentKey;
    const w = this.current;
    const a = this.ammo[key];
    if (input.shoot && this.cooldown <= 0 && !this.reloading) {
      if (a.mag > 0) {
        this._shoot(w, owner, combat);
        a.mag--;
        this.cooldown = w.cooldown;
        combat.audio?.shoot(key);
        if (a.mag === 0) this._startReload(combat); // auto-reload the instant the mag runs dry
      } else if (a.reserve > 0) {
        this._startReload(combat);                  // pulled the trigger on an empty mag → reload
      } else {
        combat.audio?.dryFire?.();                  // truly out of ammo — click; go find some
        this.cooldown = 0.25;                       // throttle the click so it doesn't machine-gun
      }
    }
  }

  // --- Reload: move rounds from the reserve into the magazine over reloadTime. ---
  _startReload(combat) {
    if (this.reloading) return;
    const key = this.currentKey, w = this.current, a = this.ammo[key];
    if (a.reserve <= 0 || a.mag >= w.magSize) return; // nothing to load / already full
    this.reloading = true;
    this.reloadTimer = w.reloadTime;
    this._reloadKey = key;
    combat.audio?.reload?.();
  }
  _finishReload() {
    this.reloading = false;
    const key = this._reloadKey; this._reloadKey = null;
    const a = this.ammo[key], w = WEAPONS[key];
    if (!a || !w) return;
    const take = Math.min(w.magSize - a.mag, a.reserve);
    a.mag += take; a.reserve -= take;
  }
  _cancelReload() { this.reloading = false; this.reloadTimer = 0; this._reloadKey = null; }

  // --- Ammo state (read by the HUD) ---
  get magCount() { return this.ammo[this.currentKey].mag; }
  get reserveCount() { return this.ammo[this.currentKey].reserve; }
  get isReloading() { return this.reloading; }

  // Refill every weapon: mags full, reserves back to their starting amount.
  // Called on spawn + at the start of each stage (Player.reset()).
  resetAmmo() {
    this.ammo = {};
    for (const key of this.loadout) {
      const w = WEAPONS[key];
      this.ammo[key] = { mag: w.magSize, reserve: w.startReserve };
    }
    this._cancelReload();
  }

  // Is there any room in ANY weapon's reserve? (so a full player skips a pickup.)
  canTakeAmmo() {
    for (const key of this.loadout) {
      if (this.ammo[key].reserve < WEAPONS[key].maxReserve) return true;
    }
    return false;
  }

  // Add reserve rounds from a pickup/drop. amounts = { pistol, rifle } (rounds),
  // each capped at that weapon's maxReserve. Returns true if anything was added.
  addAmmo(amounts) {
    let added = false;
    for (const key of this.loadout) {
      const give = amounts[key] || 0;
      if (give <= 0) continue;
      const w = WEAPONS[key], a = this.ammo[key];
      const next = Math.min(w.maxReserve, a.reserve + give);
      if (next > a.reserve) { a.reserve = next; added = true; }
    }
    return added;
  }

  _shoot(w, owner, combat) {
    owner.camera.getWorldPosition(this._origin);
    const pellets = w.pellets || 1;
    const spread = w.spread * (owner.aiming ? AIM_SPREAD_MULT : 1); // ADS tightens the cone

    for (let p = 0; p < pellets; p++) {
      this._dir.set(0, 0, -1).applyQuaternion(owner.camera.quaternion);
      if (spread > 0) {
        this._dir.x += (Math.random() - 0.5) * spread;
        this._dir.y += (Math.random() - 0.5) * spread;
        this._dir.z += (Math.random() - 0.5) * spread;
        this._dir.normalize();
      }

      combat.raycaster.set(this._origin, this._dir);
      combat.raycaster.far = w.range;
      const hits = combat.raycaster.intersectObjects(combat.hittables, false);

      // First hit that isn't the shooter's own body.
      let hit = null;
      for (const h of hits) {
        if (h.object.userData.target === owner) continue;
        hit = h; break;
      }

      if (hit) {
        this._end.copy(hit.point);
        const target = hit.object.userData.target;
        if (target && target.takeDamage) {
          // Headshot if the hit landed in the target's head zone → bonus damage.
          const head = target.headMinY != null && hit.point.y >= target.headMinY;
          const dmg = head ? w.damage * HEADSHOT_MULT : w.damage;
          target.takeDamage(dmg, hit.point, this._dir); // dir → knockback/jolt
          combat.effects.blood(hit.point);   // hit a player/enemy → blood
          combat.onHit?.({ amount: dmg, point: hit.point, attacker: owner, target, head }); // floating damage number
        } else {
          combat.effects.spark(hit.point);   // hit a wall → spark
        }
      } else {
        this._end.copy(this._origin).addScaledVector(this._dir, w.range);
      }

      // Tracer from the GUN's muzzle to the impact. The rifle (blaster) fires a
      // glowing blue laser bolt; the pistol keeps a thin warm tracer.
      owner.getMuzzleWorld(this._from);
      const opts = this.currentKey === 'rifle' ? { color: 0x3aa0ff, laser: true } : { color: 0xfff0b0 };
      combat.effects.tracer(this._from.clone(), this._end.clone(), opts);
    }
  }
}
