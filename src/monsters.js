// monsters.js — enemies with a simple finite-state-machine AI:
//   patrol -> chase (player in range) -> attack (melee range) -> die (0 HP),
//   with a brief 'stagger' flinch when shot.
// Two types: Wanderer (slow, tough) and Crawler (fast, fragile). They take
// damage through the same takeDamage(amount, point) interface as everything
// else, and deal damage to players on attack. A manager caps the active count.
import * as THREE from 'three';
import { Mimic, Stalker, CorpseAmbusher } from './specialmonsters.js';
import { bakeByMaterial, segment, disposeGroup, moveTowardSliding } from './monsterutil.js';

export const MONSTER_TYPES = {
  wanderer: {
    name: 'Wanderer', kind: 'wanderer', color: 0x463a56,
    health: 170, speed: 2.4, knockback: 1.5, // tanky, slow — a HEAVY bruiser
    damage: 34, attackRange: 2.0, attackCooldown: 1.4, // hits hard — a real threat
  },
  crawler: {
    name: 'Crawler', kind: 'crawler', color: 0x6a2a2a,
    health: 65, speed: 4.8, knockback: 3.6, // light, fast — a swarm rusher
    damage: 13, attackRange: 1.6, attackCooldown: 0.85,
  },
};

const rand = (min, max) => min + Math.random() * (max - min);
const MONSTER_RADIUS = 0.5; // for grid collision

// An invisible collider that COVERS the whole model so a shot anywhere registers.
// It's the only mesh added to the hittables list (raycast target).
function hitCollider(target, geometry, y) {
  const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
  m.position.y = y; m.userData.target = target;
  return m;
}

class Monster {
  constructor(typeKey, ctx, position, opts = {}) {
    this.ctx = ctx; // { scene, bounds, hittables, effects, audio }
    this.type = MONSTER_TYPES[typeKey];
    // Boss-summoned ELITE: tankier, hits harder, bigger + redder so it reads as a
    // minion of the boss, not a stray wanderer. (The shared type object is never
    // mutated — only these per-instance fields.)
    this.tough = !!opts.tough;
    this._dmgMul = this.tough ? 1.5 : 1;
    this.health = this.type.health * (this.tough ? 2.0 : 1);
    this.maxHealth = this.health;
    this.dead = false;
    this.state = 'chase';   // always hunt the nearest player — never passively wander
    this.attackTimer = rand(0.4, 0.8); // windup before the first hit (and desyncs a swarm's alpha-strike)
    this._flash = 0;
    this._stagger = 0;
    this._lunge = 0;
    this._hitRecoil = 0;             // quick scale-pop when shot
    this._knockVel = { x: 0, z: 0 }; // decaying knockback velocity
    this._bob = Math.random() * Math.PI * 2;
    this._growlTimer = rand(2, 5);

    // --- Behaviour role: HOW it closes on you (varied so the pack isn't one
    // head-on blob). charger = straight in; flanker = arcs in from the side;
    // ambusher = closes then bursts out in a telegraphed pounce. All home in. ---
    this.kind = this.type.kind; // 'wanderer' | 'crawler' — honour the duck-typed interface
    this.behavior = this._pickBehavior(typeKey);
    this.flankSign = Math.random() < 0.5 ? 1 : -1;
    this._pouncing = false; this._coil = 0;

    this.group = new THREE.Group();
    this._build();
    this.group.position.set(position.x, 0, position.z);
    ctx.scene.add(this.group);
    ctx.hittables.push(this.hitMesh);
  }

  _build() {
    const t = this.type;
    const visual = new THREE.Group();
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xff3a1e, emissive: 0xff1a00, emissiveIntensity: 2.6, roughness: 0.4 });

    if (t.kind === 'crawler') {
      // A low, scuttling thing: dark body, a gaping toothed maw, a cluster of red
      // eyes, and six jointed spider legs.
      this.bodyMat = new THREE.MeshStandardMaterial({ color: 0x3a1414, roughness: 0.94 });
      const mawMat = new THREE.MeshStandardMaterial({ color: 0x080404, roughness: 1 });
      const toothMat = new THREE.MeshStandardMaterial({ color: 0xd8cdba, roughness: 0.6 });
      this.bodyY = 0.34;

      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.5, 6, 10), this.bodyMat);
      body.rotation.x = Math.PI / 2; body.position.y = 0.33; visual.add(body);      // long along -Z
      const maw = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.26, 12, 1, true), mawMat);
      maw.rotation.x = -Math.PI / 2; maw.position.set(0, 0.32, -0.5); visual.add(maw); // open mouth, forward
      for (let a = 0; a < 9; a++) {                                                   // ring of teeth
        const ang = a / 9 * Math.PI * 2;
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.1, 5), toothMat);
        tooth.position.set(Math.cos(ang) * 0.15, 0.32 + Math.sin(ang) * 0.15, -0.5);
        tooth.rotation.x = -Math.PI / 2; visual.add(tooth);
      }
      for (const [ex, ey] of [[-0.12, 0.52], [0.12, 0.52], [-0.06, 0.58], [0.06, 0.58], [-0.17, 0.47], [0.17, 0.47]]) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), eyeMat); e.position.set(ex, ey, -0.32); visual.add(e);
      }
      for (const sx of [-1, 1]) for (const sz of [-0.55, -0.05, 0.45]) {              // 6 jointed legs
        visual.add(segment({ x: sx * 0.22, y: 0.3, z: sz * 0.3 }, { x: sx * 0.46, y: 0.46, z: sz * 0.32 }, 0.03, this.bodyMat));
        visual.add(segment({ x: sx * 0.46, y: 0.46, z: sz * 0.32 }, { x: sx * 0.52, y: 0, z: sz * 0.34 }, 0.024, this.bodyMat));
      }
      this.hitMesh = hitCollider(this, new THREE.BoxGeometry(0.95, 0.75, 1.4), 0.36);
      this.headMinY = 0.5;
    } else {
      // The tall "lamp-head": a hunched dark body suspended high on four jointed
      // spider legs, with a caged glowing lamp for a head and a dark hollow face.
      this.bodyMat = new THREE.MeshStandardMaterial({ color: 0x0c0a10, roughness: 0.96 });
      this._lampMat = new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffe09a, emissiveIntensity: 2.4, roughness: 0.4 });
      this.bodyY = 1.5;

      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 1.05, 6, 10), this.bodyMat);
      body.position.set(0, 1.5, 0.04); body.rotation.x = 0.12; visual.add(body);      // slight hunch
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.085, 0.46, 8), this.bodyMat);
      neck.position.set(0, 2.0, -0.04); neck.rotation.x = -0.18; visual.add(neck);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 14), this._lampMat);
      lamp.position.set(0, 2.22, -0.08); visual.add(lamp);
      for (let a = 0; a < 4; a++) {                                                    // cage bars (grille "face")
        const ang = a / 4 * Math.PI * 2;
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 5), this.bodyMat);
        bar.position.set(Math.cos(ang) * 0.16, 2.22, -0.08 + Math.sin(ang) * 0.16); visual.add(bar);
      }
      for (const dy of [0.13, -0.13]) {                                               // cage rings
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.013, 6, 16), this.bodyMat);
        ring.position.set(0, 2.22 + dy, -0.08); ring.rotation.x = Math.PI / 2; visual.add(ring);
      }
      for (const sx of [-1, 1]) {                                                      // hollow sockets + dim red pupils
        const socket = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), this.bodyMat);
        socket.position.set(sx * 0.07, 2.24, -0.23); visual.add(socket);
        const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 6), eyeMat);
        pupil.position.set(sx * 0.07, 2.24, -0.26); visual.add(pupil);
      }
      for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {                   // 4 jointed spider legs
        visual.add(segment({ x: sx * 0.16, y: 1.4, z: sz * 0.12 }, { x: sx * 0.56, y: 1.55, z: sz * 0.42 }, 0.04, this.bodyMat));
        visual.add(segment({ x: sx * 0.56, y: 1.55, z: sz * 0.42 }, { x: sx * 0.6, y: 0, z: sz * 0.5 }, 0.032, this.bodyMat));
      }
      for (const sx of [-1, 1]) {                                                      // thin dangling arms
        visual.add(segment({ x: sx * 0.12, y: 1.75, z: 0.06 }, { x: sx * 0.27, y: 1.0, z: 0.14 }, 0.034, this.bodyMat));
      }
      this.hitMesh = hitCollider(this, new THREE.CapsuleGeometry(0.4, 1.7, 4, 8), 1.25);
      this.headMinY = 1.95;
    }

    this.group.add(bakeByMaterial(visual)); // collapse all that detail to ~3-4 draw calls
    this.group.add(this.hitMesh);

    // Per-instance variety so two of the same type don't read as identical twins.
    // Elites are noticeably bigger so the boss's wave stands out at a glance.
    this._baseScale = (0.9 + Math.random() * 0.28) * (this.tough ? 1.35 : 1);
    this.group.scale.setScalar(this._baseScale);
    this.bodyMat.color.offsetHSL((Math.random() - 0.5) * 0.06, 0, (Math.random() - 0.5) * 0.12);
    if (this.tough) this.bodyMat.color.lerp(new THREE.Color(0x8a1010), 0.5); // angry red elite tint
    if (this._lampMat) this._lampMat.emissive.offsetHSL((Math.random() - 0.5) * 0.05, 0, 0);
  }

  takeDamage(amount, point, dir) {
    if (this.dead) return;
    this.health -= amount;
    this._flash = 0.08;
    this._stagger = 0.14;                 // brief flinch (no movement)
    this._hitRecoil = 1;                  // visible scale-pop
    this.bodyMat.emissive.setHex(0x884400);
    if (dir) {                            // shove away from the shooter
      const hl = Math.hypot(dir.x, dir.z) || 1;
      this._knockVel.x += (dir.x / hl) * this.type.knockback;
      this._knockVel.z += (dir.z / hl) * this.type.knockback;
    }
    if (this.health <= 0) this._die();
  }

  _die() {
    this.dead = true;
    const i = this.ctx.hittables.indexOf(this.hitMesh);
    if (i >= 0) this.ctx.hittables.splice(i, 1);
    this.ctx.effects.blood(this.group.position.clone().setY(this.bodyY));
    this.ctx.audio?.monsterDie?.();
    this.ctx.audio?.kill?.(); // monster-kill sound
    if (this.type.kind === 'crawler') this.ctx.audio?.killSmall?.(); // the little one gets the joke sound
    else if (Math.random() < 0.15) this.ctx.audio?.funny?.(); // occasional funny taunt on a kill
    this.ctx.scene.remove(this.group);
    disposeGroup(this.group); // free the per-instance baked geometry/materials
  }

  update(dt, players) {
    if (this.dead) return;

    // Flash decay.
    if (this._flash > 0) {
      this._flash -= dt;
      if (this._flash <= 0) this.bodyMat.emissive.setHex(0x000000);
    }

    // Nearest LIVING player (ignore downed ones).
    const pos = this.group.position;
    let nearest = null, nd = Infinity;
    for (const p of players) {
      if (p.downed) continue;
      const d = Math.hypot(p.body.position.x - pos.x, p.body.position.z - pos.z);
      if (d < nd) { nd = d; nearest = p; }
    }
    if (!nearest) return; // everyone down → idle in place

    const t = this.type;

    // Stagger: flinch in place, no movement/attack this frame.
    if (this._stagger > 0) {
      this._stagger -= dt;
    } else {
      // --- Always homing in: attack when in range, otherwise close the gap ---
      const inRange = nd <= t.attackRange * (this.state === 'attack' ? 1.3 : 1.0); // hysteresis
      if (inRange) {
        this.state = 'attack';
        this._face(nearest.body.position.x - pos.x, nearest.body.position.z - pos.z);
        this.attackTimer -= dt;
        if (this.attackTimer <= 0) {
          this.attackTimer = t.attackCooldown;
          const dmg = t.damage * this._dmgMul; // elites (boss adds) hit harder
          const ax = nearest.body.position.x - pos.x, az = nearest.body.position.z - pos.z;
          const al = Math.hypot(ax, az) || 1;
          nearest.takeDamage(dmg, null, { x: ax / al, z: az / al }); // shove the player away
          this.ctx.effects.blood(nearest.body.position.clone().setY(1.1));
          this.ctx.onDamage?.({ amount: dmg, point: nearest.body.position.clone().setY(1.4), attacker: this, target: nearest }); // floating "damage taken"
          this.ctx.audio?.monsterHit?.();
          this._lunge = 0.15;
        }
      } else {
        this.state = 'chase';
        this._advance(nearest, nd, t, dt, players); // role-varied approach
      }
    }

    // Occasional growl while hunting.
    this._growlTimer -= dt;
    if (this._growlTimer <= 0) {
      this.ctx.audio?.growl?.();
      this._growlTimer = rand(3, 6);
    }

    // Scale: per-instance base size + an ambush coil squash, else lunge/recoil pop.
    if (this._lunge > 0) this._lunge -= dt;
    if (this._hitRecoil > 0) this._hitRecoil -= dt * 6;
    const bs = this._baseScale;
    if (this._coil > 0) {
      const c = Math.sin((1 - this._coil / 0.3) * Math.PI); // hunch: 0 -> 1 -> 0
      this.group.scale.set(bs * (1 + c * 0.18), bs * (1 - c * 0.22), bs * (1 + c * 0.18));
    } else {
      this.group.scale.setScalar(bs * (1 + Math.max(0, this._lunge) * 1.4 + Math.max(0, this._hitRecoil) * 0.3));
    }

    // Bob + a subtle side-to-side scuttle so the baked legs don't read as gliding.
    this._bob += dt * 8;
    this.group.position.y = Math.abs(Math.sin(this._bob)) * (t.kind === 'crawler' ? 0.04 : 0.08);
    this.group.rotation.z = Math.sin(this._bob * 2) * (t.kind === 'crawler' ? 0.045 : 0.022);

    // Lamp-head glow: gentle pulse + a short sputtery flicker (clamped > 0; cheap, no real light).
    if (this._lampMat) {
      this._flickerT = this._flickerT > 0 ? this._flickerT - dt : (Math.random() < 0.03 ? 0.06 + Math.random() * 0.1 : 0);
      const dip = this._flickerT > 0 ? 1.6 * Math.min(1, this._flickerT * 12) : 0;
      this._lampMat.emissiveIntensity = Math.max(0.15, 2.0 + Math.sin(this._bob * 2.4) * 0.5 - dip);
    }

    // Knockback from being shot (decays quickly, stays in the room).
    if (this._knockVel.x !== 0 || this._knockVel.z !== 0) {
      pos.x += this._knockVel.x * dt;
      pos.z += this._knockVel.z * dt;
      const decay = Math.max(0, 1 - dt * 10);
      this._knockVel.x *= decay; this._knockVel.z *= decay;
      if (Math.abs(this._knockVel.x) < 0.01) this._knockVel.x = 0;
      if (Math.abs(this._knockVel.z) < 0.01) this._knockVel.z = 0;
      const c = this.ctx.level.collide(pos.x, pos.z, MONSTER_RADIUS);
      pos.x = c.x; pos.z = c.z;
    }
  }

  _moveToward(tx, tz, speed, dt) {
    moveTowardSliding(this.group, this.ctx.level, MONSTER_RADIUS, tx, tz, speed, dt, this.flankSign);
  }

  _face(dx, dz) {
    if (dx !== 0 || dz !== 0) this.group.rotation.y = Math.atan2(-dx, -dz);
  }

  _pickBehavior(typeKey) {
    const r = Math.random();
    if (typeKey === 'crawler') return r < 0.42 ? 'ambusher' : (r < 0.82 ? 'charger' : 'flanker'); // fast rushers
    return r < 0.40 ? 'flanker' : (r < 0.75 ? 'ambusher' : 'charger');                            // methodical wanderer
  }

  // Chase movement, varied by role.
  _advance(target, nd, t, dt, players) {
    const pos = this.group.position;
    const px = target.body.position.x, pz = target.body.position.z;
    const los = !this.ctx.level.losClear || this.ctx.level.losClear(pos.x, pos.z, px, pz);
    // Only the final approach (close AND in clear sight) goes straight at the player.
    // Anything further — or blocked — routes THROUGH the maze via the flow field. A
    // thin line of sight can be clear across a long open lane while the monster's
    // 0.5 m body snags on pillar edges, so far direct chases stall out; the cell path
    // keeps the whole body on open tiles, around walls and through doorways.
    if (nd > 4 || !los) {
      const wp = this.ctx.level.flowWaypoint && this.ctx.level.flowWaypoint(pos.x, pos.z);
      this._moveToward(wp ? wp.x : px, wp ? wp.z : pz, t.speed, dt);
      return;
    }
    if (this.behavior === 'ambusher') {
      this._ambush(target, nd, t, dt, players);
    } else {
      this._moveToward(px, pz, t.speed, dt); // close in for the kill
    }
  }

  // Home in, then BURST out in a telegraphed pounce when close (the "ambush").
  _ambush(target, nd, t, dt, players) {
    const pos = this.group.position;
    const px = target.body.position.x, pz = target.body.position.z;
    const pounceRange = t.attackRange * 2.6;
    if (this._coil > 0) { this._coil -= dt; this._face(px - pos.x, pz - pos.z); return; } // winding up — hunch and hold
    if (this._pouncing && nd > pounceRange) this._pouncing = false; // escaped the pounce → re-arm for next time
    if (this._pouncing || nd <= pounceRange) {
      if (!this._pouncing) { // telegraph: coil + sting, THEN burst out
        this._pouncing = true; this._coil = 0.3; this.ctx.audio?.sting?.(); this.ctx.audio?.growl?.(); return;
      }
      this._moveToward(px, pz, t.speed * 1.6, dt); // explosive rush
    } else {
      this._moveToward(px, pz, t.speed, dt); // close the gap at full speed
    }
  }
}

export class MonsterManager {
  constructor(ctx) {
    this.ctx = ctx;
    this.monsters = [];
    this.maxActive = 3;       // fewer enemies — tense, not a swarm
    this.spawnInterval = 7;   // slow trickle
    this.spawnTimer = 2.0;
    this.specials = true;     // include the Mimic + Stalker in the spawn mix
    this.surge = false;       // climax mode: mixed all-types swarm (set by survive objective)
    this.corpseSpawned = false; // at most one corpse-ambusher per stage
  }

  get count() { return this.monsters.length; }

  // Clear all monsters (used on stage restart / game over).
  reset() {
    for (const m of this.monsters) {
      const i = this.ctx.hittables.indexOf(m.hitMesh);
      if (i >= 0) this.ctx.hittables.splice(i, 1);
      this.ctx.scene.remove(m.group);
      if (m.fx) { this.ctx.scene.remove(m.fx); disposeGroup(m.fx); } // boss world-space decal group
      if (m.kind !== 'mimic') disposeGroup(m.group); // mimic reuses buildCharacter() resources — leave it
    }
    this.monsters = [];
    this.spawnTimer = 1.0;
    this.surge = false; // each stage starts calm; the survive objective re-enables it
    this.corpseSpawned = false;
  }

  // Clear every monster EXCEPT the boss (used at the boss's death so the arena is
  // clean for his death cutscene while his body stays on screen to be animated).
  clearAdds() {
    for (let i = this.monsters.length - 1; i >= 0; i--) {
      const m = this.monsters[i];
      if (m.kind === 'boss') continue;
      const k = this.ctx.hittables.indexOf(m.hitMesh);
      if (k >= 0) this.ctx.hittables.splice(k, 1);
      this.ctx.scene.remove(m.group);
      if (m.fx) { this.ctx.scene.remove(m.fx); disposeGroup(m.fx); }
      if (m.kind !== 'mimic') disposeGroup(m.group);
      this.monsters.splice(i, 1);
    }
  }

  spawn(typeKey, position) {
    if (this.monsters.length >= this.maxActive) return;
    this.monsters.push(new Monster(typeKey, this.ctx, position));
    this.ctx.audio?.sting?.(); // a new entity has appeared in the level
  }

  // Spawn ignoring maxActive — used by the boss to summon adds (it caps itself).
  forceSpawn(typeKey, position, opts) {
    const m = new Monster(typeKey, this.ctx, position, opts);
    this.monsters.push(m);
    return m;
  }

  _spawnPoint(players) {
    // Survival surge: ring the players (9–22 m) so the swarm actually reaches them
    // within a few seconds and the pressure never lets up. Other stages spawn deep
    // in the maze, so monsters appear further off and ambush rather than crowd in.
    return this.surge
      ? this.ctx.level.randomFloorPoint(players, 9, 22)
      : this.ctx.level.randomFloorPoint(players, 9);
  }

  update(dt, players) {
    // Drop the dead — and let a kill roll for an ammo drop (never the boss).
    for (let i = this.monsters.length - 1; i >= 0; i--) {
      const m = this.monsters[i];
      if (m.dead) {
        if (m.kind !== 'boss') this.ctx.onKill?.(m);
        this.monsters.splice(i, 1);
      }
    }
    // Keep the room populated up to the cap (timed spawns).
    this.spawnTimer -= dt;
    if (this.monsters.length < this.maxActive && this.spawnTimer <= 0) {
      this._spawnOne(players);
      this.spawnTimer = this.spawnInterval;
    }
    if (this.ctx.level.computeFlow) this.ctx.level.computeFlow(players); // refresh the nav field so every monster can path to the players
    for (const mon of this.monsters) mon.update(dt, players);
  }

  // Choose what to spawn: keep exactly one Stalker around, sprinkle in a Mimic or
  // two, otherwise a regular Wanderer/Crawler.
  _spawnOne(players) {
    const pos = this._spawnPoint(players);
    if (this.specials && this.surge) {
      // Climax: a mix of ALL types — up to 2 stalkers + a few mimics in the swarm.
      const stalkers = this.monsters.reduce((n, m) => n + (m.kind === 'stalker' ? 1 : 0), 0);
      const mimics = this.monsters.reduce((n, m) => n + (m.kind === 'mimic' ? 1 : 0), 0);
      const r = Math.random();
      if (stalkers < 2 && r < 0.14) { this.monsters.push(new Stalker(this.ctx, pos)); return; }
      if (mimics < 3 && r < 0.26) { this.monsters.push(new Mimic(this.ctx, pos)); return; }
      this.spawn(Math.random() < 0.5 ? 'wanderer' : 'crawler', pos);
      return;
    }
    if (this.specials) {
      const hasStalker = this.monsters.some((m) => m.kind === 'stalker');
      if (!hasStalker) { this.monsters.push(new Stalker(this.ctx, pos)); return; }
      if (!this.corpseSpawned) { // one hidden corpse-ambusher, lying in wait
        this.corpseSpawned = true; this.monsters.push(new CorpseAmbusher(this.ctx, pos)); return;
      }
      const mimics = this.monsters.reduce((n, m) => n + (m.kind === 'mimic' ? 1 : 0), 0);
      if (mimics < 2 && Math.random() < 0.3) { this.monsters.push(new Mimic(this.ctx, pos)); return; }
    }
    this.spawn(Math.random() < 0.6 ? 'wanderer' : 'crawler', pos);
  }
}
