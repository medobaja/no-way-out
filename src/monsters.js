// monsters.js — enemies with a simple finite-state-machine AI:
//   patrol -> chase (player in range) -> attack (melee range) -> die (0 HP),
//   with a brief 'stagger' flinch when shot.
// Two types: Wanderer (slow, tough) and Crawler (fast, fragile). They take
// damage through the same takeDamage(amount, point) interface as everything
// else, and deal damage to players on attack. A manager caps the active count.
import * as THREE from 'three';
import { Mimic, Stalker } from './specialmonsters.js';

export const MONSTER_TYPES = {
  wanderer: {
    name: 'Wanderer', kind: 'wanderer', color: 0x463a56,
    health: 100, speed: 1.9, patrolSpeed: 0.8, knockback: 1.8, // heavy — shoves back less
    damage: 18, attackRange: 1.8, attackCooldown: 1.3, sightRange: 8, // lurks until you're close, hits hard
  },
  crawler: {
    name: 'Crawler', kind: 'crawler', color: 0x6a2a2a,
    health: 45, speed: 4.3, patrolSpeed: 1.2, knockback: 3.8, // light — jolts back hard
    damage: 8, attackRange: 1.5, attackCooldown: 0.9, sightRange: 11, // ambush-rusher
  },
};

const rand = (min, max) => min + Math.random() * (max - min);
const MONSTER_RADIUS = 0.5; // for grid collision

// An invisible collider that COVERS the whole model so a shot anywhere registers.
// It's the only mesh added to the hittables list (raycast target).
function hitCollider(target, geometry, y) {
  const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  m.position.y = y; m.userData.target = target;
  return m;
}

class Monster {
  constructor(typeKey, ctx, position) {
    this.ctx = ctx; // { scene, bounds, hittables, effects, audio }
    this.type = MONSTER_TYPES[typeKey];
    this.health = this.type.health;
    this.maxHealth = this.type.health;
    this.dead = false;
    this.state = 'patrol';
    this.attackTimer = 0;
    this._flash = 0;
    this._stagger = 0;
    this._lunge = 0;
    this._hitRecoil = 0;             // quick scale-pop when shot
    this._knockVel = { x: 0, z: 0 }; // decaying knockback velocity
    this._idle = rand(0, 3); // lurk/pause timer while patrolling
    this._bob = Math.random() * Math.PI * 2;
    this._growlTimer = rand(2, 5);

    this.group = new THREE.Group();
    this._build();
    this.group.position.set(position.x, 0, position.z);
    ctx.scene.add(this.group);
    ctx.hittables.push(this.hitMesh);

    this.patrolTarget = this._randomPoint();
  }

  _build() {
    const t = this.type;
    this.bodyMat = new THREE.MeshStandardMaterial({ color: t.color, roughness: 0.92 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xff4a2a, emissive: 0xff2a00, emissiveIntensity: 2.2, roughness: 0.4 });
    const eye = () => new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), eyeMat);

    if (t.kind === 'crawler') {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.55, 6, 10), this.bodyMat);
      body.rotation.x = Math.PI / 2; // lie low, long along forward (-Z)
      body.position.y = 0.34;
      this.group.add(body);
      this.bodyY = 0.34;
      // Invisible box covering the whole low body (+ legs) — any shot registers.
      this.hitMesh = hitCollider(this, new THREE.BoxGeometry(0.85, 0.7, 1.35), 0.35);
      this.headMinY = 0.55; // a shot on the top counts as a headshot
      this.group.add(this.hitMesh);

      const eyeL = eye(); eyeL.position.set(-0.12, 0.42, -0.42);
      const eyeR = eye(); eyeR.position.set(0.12, 0.42, -0.42);
      this.group.add(eyeL, eyeR);

      const legMat = new THREE.MeshStandardMaterial({ color: 0x301414, roughness: 0.9 });
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 0, 1]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.34), legMat);
          leg.position.set(sx * 0.32, 0.14, sz * 0.22);
          leg.rotation.y = sx * 0.5;
          this.group.add(leg);
        }
      }
    } else { // wanderer — a tall, spindly "lamp-head" entity (dark, with a glowing head)
      this.bodyMat = new THREE.MeshStandardMaterial({ color: 0x0c0a10, roughness: 0.95 }); // dark silhouette
      // Thin central body (visual only).
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.05, 6, 10), this.bodyMat);
      body.position.y = 1.35; this.group.add(body); this.bodyY = 1.35;
      // Invisible full-height hit capsule (legs → lamp) so a shot anywhere lands.
      this.hitMesh = hitCollider(this, new THREE.CapsuleGeometry(0.4, 1.7, 4, 8), 1.25);
      this.headMinY = 1.95; // the glowing lamp = the head
      this.group.add(this.hitMesh);
      // Dark neck + glowing lamp head.
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.42, 8), this.bodyMat);
      neck.position.y = 1.98; this.group.add(neck);
      this._lampMat = new THREE.MeshStandardMaterial({ color: 0xfff2c4, emissive: 0xffe09a, emissiveIntensity: 2.4, roughness: 0.4 });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12), this._lampMat);
      lamp.position.y = 2.22; this.group.add(lamp);
      // Long spindly legs splayed out to the floor (spider stance).
      const legGeo = new THREE.CapsuleGeometry(0.05, 1.5, 4, 6);
      for (const [sx, sz, rz, rx] of [[-1, 1, 0.5, -0.4], [1, 1, -0.5, -0.4], [-1, -1, 0.5, 0.4], [1, -1, -0.5, 0.4]]) {
        const leg = new THREE.Mesh(legGeo, this.bodyMat);
        leg.position.set(sx * 0.4, 0.78, sz * 0.28);
        leg.rotation.z = rz; leg.rotation.x = rx;
        this.group.add(leg);
      }
      // A pair of thin dangling arms.
      for (const sx of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.9, 4, 6), this.bodyMat);
        arm.position.set(sx * 0.24, 1.2, 0.05); arm.rotation.z = sx * 0.2;
        this.group.add(arm);
      }
    }
  }

  _randomPoint() {
    return this.ctx.level.randomFloorPoint();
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
    if (this.state === 'patrol') this.state = 'chase'; // shooting wakes it up
    if (this.health <= 0) this._die();
  }

  _die() {
    this.dead = true;
    const i = this.ctx.hittables.indexOf(this.hitMesh);
    if (i >= 0) this.ctx.hittables.splice(i, 1);
    this.ctx.effects.blood(this.group.position.clone().setY(this.bodyY));
    this.ctx.audio?.monsterDie?.();
    this.ctx.audio?.killConfirm?.(); // satisfying "kill confirmed" ding
    if (this.type.kind === 'crawler') this.ctx.audio?.killSmall?.(); // the little one gets the joke sound
    else if (Math.random() < 0.15) this.ctx.audio?.funny?.(); // occasional funny taunt on a kill
    this.ctx.scene.remove(this.group);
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
    if (!nearest) { this.state = 'patrol'; return; } // everyone down → idle

    const t = this.type;

    // Stagger: flinch in place, no movement/attack this frame.
    if (this._stagger > 0) {
      this._stagger -= dt;
    } else {
      // --- Finite state machine ---
      if (this.state === 'patrol') {
        if (nd < t.sightRange) {
          this.state = 'chase';
          this.ctx.audio?.growl?.();
        } else if (this._idle > 0) {
          this._idle -= dt; // lurk in place — stand still and wait
        } else {
          this._moveToward(this.patrolTarget.x, this.patrolTarget.z, t.patrolSpeed, dt);
          if (Math.hypot(this.patrolTarget.x - pos.x, this.patrolTarget.z - pos.z) < 0.6) {
            this.patrolTarget = this._randomPoint();
            this._idle = rand(2, 5); // pause and lurk before roaming again
          }
        }
      } else if (this.state === 'chase') {
        if (nd > t.sightRange * 1.6) this.state = 'patrol';
        else if (nd <= t.attackRange) this.state = 'attack';
        else this._moveToward(nearest.body.position.x, nearest.body.position.z, t.speed, dt);
      } else if (this.state === 'attack') {
        this._face(nearest.body.position.x - pos.x, nearest.body.position.z - pos.z);
        if (nd > t.attackRange * 1.2) {
          this.state = 'chase';
        } else {
          this.attackTimer -= dt;
          if (this.attackTimer <= 0) {
            this.attackTimer = t.attackCooldown;
            const ax = nearest.body.position.x - pos.x, az = nearest.body.position.z - pos.z;
            const al = Math.hypot(ax, az) || 1;
            nearest.takeDamage(t.damage, null, { x: ax / al, z: az / al }); // shove the player away
            this.ctx.effects.blood(nearest.body.position.clone().setY(1.1));
            this.ctx.onDamage?.({ amount: t.damage, point: nearest.body.position.clone().setY(1.4), attacker: this, target: nearest }); // floating "damage taken"
            this.ctx.audio?.monsterHit?.();
            this._lunge = 0.15;
          }
        }
      }
    }

    // Occasional growl while hunting.
    this._growlTimer -= dt;
    if (this._growlTimer <= 0) {
      if (this.state !== 'patrol') this.ctx.audio?.growl?.();
      this._growlTimer = rand(3, 6);
    }

    // Lunge (attack) + hit-recoil scale pop.
    if (this._lunge > 0) this._lunge -= dt;
    if (this._hitRecoil > 0) this._hitRecoil -= dt * 6;
    this.group.scale.setScalar(1 + Math.max(0, this._lunge) * 1.4 + Math.max(0, this._hitRecoil) * 0.3);

    // Subtle bob while active.
    this._bob += dt * (this.state === 'patrol' ? 4 : 8);
    this.group.position.y = Math.abs(Math.sin(this._bob)) * (t.kind === 'crawler' ? 0.04 : 0.08);

    // Lamp-head glow: gentle pulse with the odd flicker (cheap, no real light).
    if (this._lampMat) this._lampMat.emissiveIntensity = 2.0 + Math.sin(this._bob * 2.4) * 0.5 - (Math.random() < 0.05 ? 1.3 : 0);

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
    const pos = this.group.position;
    let dx = tx - pos.x, dz = tz - pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.001) {
      dx /= d; dz /= d;
      pos.x += dx * speed * dt;
      pos.z += dz * speed * dt;
      this._face(dx, dz);
    }
    const c = this.ctx.level.collide(pos.x, pos.z, MONSTER_RADIUS);
    pos.x = c.x; pos.z = c.z;
  }

  _face(dx, dz) {
    if (dx !== 0 || dz !== 0) this.group.rotation.y = Math.atan2(-dx, -dz);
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
  }

  get count() { return this.monsters.length; }

  // Clear all monsters (used on stage restart / game over).
  reset() {
    for (const m of this.monsters) {
      const i = this.ctx.hittables.indexOf(m.hitMesh);
      if (i >= 0) this.ctx.hittables.splice(i, 1);
      this.ctx.scene.remove(m.group);
    }
    this.monsters = [];
    this.spawnTimer = 1.0;
  }

  spawn(typeKey, position) {
    if (this.monsters.length >= this.maxActive) return;
    this.monsters.push(new Monster(typeKey, this.ctx, position));
    this.ctx.audio?.sting?.(); // a new entity has appeared in the level
  }

  _spawnPoint(players) {
    // A floor tile well away from the players, so monsters appear deeper in the
    // maze and ambush rather than crowd in.
    return this.ctx.level.randomFloorPoint(players, 9);
  }

  update(dt, players) {
    // Drop the dead.
    for (let i = this.monsters.length - 1; i >= 0; i--) {
      if (this.monsters[i].dead) this.monsters.splice(i, 1);
    }
    // Keep the room populated up to the cap (timed spawns).
    this.spawnTimer -= dt;
    if (this.monsters.length < this.maxActive && this.spawnTimer <= 0) {
      this._spawnOne(players);
      this.spawnTimer = this.spawnInterval;
    }
    for (const mon of this.monsters) mon.update(dt, players);
  }

  // Choose what to spawn: keep exactly one Stalker around, sprinkle in a Mimic or
  // two, otherwise a regular Wanderer/Crawler.
  _spawnOne(players) {
    const pos = this._spawnPoint(players);
    if (this.specials) {
      const hasStalker = this.monsters.some((m) => m.kind === 'stalker');
      if (!hasStalker) { this.monsters.push(new Stalker(this.ctx, pos)); return; }
      const mimics = this.monsters.reduce((n, m) => n + (m.kind === 'mimic' ? 1 : 0), 0);
      if (mimics < 2 && Math.random() < 0.3) { this.monsters.push(new Mimic(this.ctx, pos)); return; }
    }
    this.spawn(Math.random() < 0.6 ? 'wanderer' : 'crawler', pos);
  }
}
