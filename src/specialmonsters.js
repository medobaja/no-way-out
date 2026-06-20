// specialmonsters.js — the two "special" enemies. They're held in the same
// MonsterManager list as the regular ones and use the same duck-typed interface:
//   update(dt, players), takeDamage(amount, point, dir), .dead, .hitMesh, .group,
//   and a .kind tag ('mimic' | 'stalker') so the manager can limit how many spawn.
//
//   • Mimic   — disguised as a hazmat teammate (character + nametag + held gun).
//     Reveals its true monster form when SHOT or when it ATTACKS, then hunts fast.
//   • Stalker — Weeping-Angel style: advances + attacks ONLY when NO living player
//     is looking at it (inside a view cone AND with line of sight). Frozen while
//     watched (still shootable); backs off a little if stared at point-blank.
import * as THREE from 'three';
import { buildCharacter, makeNametag, buildWeaponModel } from './characters.js';
import { bakeByMaterial, seenByAny } from './monsterutil.js';
import { makeBody } from './decorations.js';

const PRESETS = ['detective', 'soldier', 'medic', 'survivor'];
const COLORS = [0xff5a4d, 0x4dc3ff, 0x8aff5a, 0xffd24d, 0xc06bff, 0xff8a3a];
const NAMES = ['NICK', 'MARA', 'COLE', 'RAVEN', 'JONAH', 'ELLA', 'SAGE', 'REED'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function invisibleHitbox(target, radius = 0.42, length = 1.0, y = 0.9) {
  const m = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius, length, 4, 10),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
  );
  m.position.y = y;
  m.userData.target = target;
  return m;
}

function nearestLiving(players, pos) {
  let nearest = null, nd = Infinity;
  for (const p of players) {
    if (p.downed) continue;
    const d = Math.hypot(p.body.position.x - pos.x, p.body.position.z - pos.z);
    if (d < nd) { nd = d; nearest = p; }
  }
  return { nearest, nd };
}

// ===================== MIMIC =====================
export class Mimic {
  constructor(ctx, position) {
    this.ctx = ctx;
    this.kind = 'mimic';
    this.dead = false;
    this.revealed = false;
    this.health = 70; this.maxHealth = 70;
    this.attackTimer = 0;
    this._flash = 0;
    this._knockVel = { x: 0, z: 0 };
    this._walk = Math.random() * Math.PI * 2;
    this.speed = 4.3;       // when revealed (a fast rusher)
    this.lurkSpeed = 1.7;   // disguised, sidling closer
    this.damage = 14; this.attackRange = 1.8; this.attackCooldown = 1.1; this.knockback = 3.0;

    this.group = new THREE.Group();

    // --- Disguise: a convincing teammate (character + held gun + nametag) ---
    const color = pick(COLORS);
    this.disguise = buildCharacter({ preset: pick(PRESETS), variant: Math.random() < 0.5 ? 'male' : 'female', color });
    this._parts = this.disguise.userData.parts;
    this._parts.rArm.rotation.x = 1.5; // hold pose, like a real player
    const gun = buildWeaponModel(Math.random() < 0.5 ? 'pistol' : 'rifle');
    gun.rotation.set(-Math.PI / 2, 0, 0); gun.position.set(0, -0.04, 0);
    this._parts.rHand.add(gun);
    this.nametag = makeNametag(pick(NAMES), color);
    this.nametag.position.set(0, 2.05, 0);
    this.group.add(this.disguise, this.nametag);

    // --- True monster form (hidden until revealed) ---
    this.trueForm = this._buildTrueForm();
    this.trueForm.visible = false;
    this.group.add(this.trueForm);

    this.headMinY = 1.5; // head ~1.7 (true form) / ~1.6 (disguise)
    this.hitMesh = invisibleHitbox(this, 0.42, 1.5, 1.0); // full-height: covers the head too
    this.group.add(this.hitMesh);
    ctx.hittables.push(this.hitMesh);

    this.group.position.set(position.x, 0, position.z);
    ctx.scene.add(this.group);
  }

  _buildTrueForm() {
    const v = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x150a0c, roughness: 0.95 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff1500, emissiveIntensity: 2.6 });
    const mawMat = new THREE.MeshStandardMaterial({ color: 0x070303, roughness: 1 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 1.0, 6, 10), dark); body.position.y = 1.0; v.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), dark); head.position.set(0, 1.72, 0.04); head.scale.set(1, 1.3, 1); v.add(head);
    const maw = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), mawMat); maw.position.set(0, 1.62, -0.2); maw.scale.set(0.8, 1.4, 0.5); v.add(maw); // gaping mouth
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), eyeMat); eye.position.set(sx * 0.11, 1.78, -0.2); v.add(eye);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.95, 4, 8), dark); arm.position.set(sx * 0.42, 1.0, 0); arm.rotation.z = sx * 0.12; v.add(arm);
    }
    return bakeByMaterial(v); // static form — collapse to ~3 draw calls
  }

  takeDamage(amount, point, dir) {
    if (this.dead) return;
    if (!this.revealed) this._reveal(); // shooting the "teammate" reveals it
    this.health -= amount;
    this._flash = 0.08;
    if (dir) {
      const hl = Math.hypot(dir.x, dir.z) || 1;
      this._knockVel.x += (dir.x / hl) * this.knockback;
      this._knockVel.z += (dir.z / hl) * this.knockback;
    }
    if (this.health <= 0) this._die();
  }

  _reveal() {
    if (this.revealed) return;
    this.revealed = true;
    this.disguise.visible = false;
    this.nametag.visible = false;
    this.trueForm.visible = true;
    this.ctx.audio?.sting?.();
    this.ctx.audio?.growl?.();
    this.ctx.audio?.funny?.(); // the impostor "gotcha" moment
  }

  update(dt, players) {
    if (this.dead) return;
    if (this._flash > 0) this._flash -= dt;
    const pos = this.group.position;
    const { nearest, nd } = nearestLiving(players, pos);
    if (!nearest) return;

    this.attackTimer -= dt;
    if (nd <= this.attackRange) {
      this._face(nearest.body.position.x - pos.x, nearest.body.position.z - pos.z);
      if (this.attackTimer <= 0) {
        this._reveal(); // attacking reveals it
        this.attackTimer = this.attackCooldown;
        const ax = nearest.body.position.x - pos.x, az = nearest.body.position.z - pos.z;
        const al = Math.hypot(ax, az) || 1;
        nearest.takeDamage(this.damage, null, { x: ax / al, z: az / al });
        this.ctx.effects.blood(nearest.body.position.clone().setY(1.1));
        this.ctx.audio?.monsterHit?.();
        this.ctx.onDamage?.({ amount: this.damage, point: nearest.body.position.clone().setY(1.4), attacker: this, target: nearest });
      }
    } else {
      this._moveToward(nearest.body.position.x, nearest.body.position.z, this.revealed ? this.speed : this.lurkSpeed, dt);
    }

    // Disguise walk: legs + left arm swing; the gun arm stays in the hold pose.
    if (!this.revealed && this._parts) {
      this._walk += dt * 6;
      const s = Math.sin(this._walk) * 0.4, p = this._parts;
      p.lLeg.rotation.x = s; p.rLeg.rotation.x = -s; p.lArm.rotation.x = -s * 0.6;
    }

    this._applyKnockback(dt);
    const c = this.ctx.level.collide(pos.x, pos.z, 0.5);
    pos.x = c.x; pos.z = c.z;
  }

  _moveToward(tx, tz, speed, dt) {
    const pos = this.group.position;
    let dx = tx - pos.x, dz = tz - pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.001) { dx /= d; dz /= d; pos.x += dx * speed * dt; pos.z += dz * speed * dt; this._face(dx, dz); }
  }
  _face(dx, dz) { if (dx || dz) this.group.rotation.y = Math.atan2(-dx, -dz); }
  _applyKnockback(dt) {
    const pos = this.group.position;
    if (!this._knockVel.x && !this._knockVel.z) return;
    pos.x += this._knockVel.x * dt; pos.z += this._knockVel.z * dt;
    const decay = Math.max(0, 1 - dt * 10);
    this._knockVel.x *= decay; this._knockVel.z *= decay;
    if (Math.abs(this._knockVel.x) < 0.01) this._knockVel.x = 0;
    if (Math.abs(this._knockVel.z) < 0.01) this._knockVel.z = 0;
  }

  _die() {
    this.dead = true;
    const i = this.ctx.hittables.indexOf(this.hitMesh);
    if (i >= 0) this.ctx.hittables.splice(i, 1);
    this.ctx.effects.blood(this.group.position.clone().setY(1.1));
    this.ctx.audio?.monsterDie?.();
    this.ctx.audio?.killConfirm?.();
    this.ctx.scene.remove(this.group);
  }
}

// ===================== STALKER =====================
export class Stalker {
  constructor(ctx, position) {
    this.ctx = ctx;
    this.kind = 'stalker';
    this.dead = false;
    this.health = 150; this.maxHealth = 150; // tanky — you must hold it in view to kill it
    this.attackTimer = 0;
    this._flash = 0;
    this._knockVel = { x: 0, z: 0 };
    this._bob = Math.random() * Math.PI * 2;
    this._seen = false; this._losTimer = 0;
    this.unseenSpeed = 5.6; this.damage = 30; this.attackRange = 2.0; this.attackCooldown = 1.3; this.knockback = 1.5;
    this.seeRange = 30; this.coneCos = Math.cos(0.95); // ~54° half-angle "on screen"

    this.group = new THREE.Group();
    this.bodyMat = new THREE.MeshStandardMaterial({ color: 0xb7b1a3, roughness: 0.85 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff1200, emissiveIntensity: 2.2 });
    const mawMat = new THREE.MeshStandardMaterial({ color: 0x0a0606, roughness: 1 });
    // A tall, gaunt, pale figure: long limbs, sunken red eyes, a gaping mouth.
    const visual = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 1.5, 6, 10), this.bodyMat); torso.position.y = 1.3; visual.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), this.bodyMat); head.position.set(0, 2.25, 0); head.scale.set(0.85, 1.25, 0.85); visual.add(head);
    const maw = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), mawMat); maw.position.set(0, 2.16, -0.16); maw.scale.set(0.7, 1.3, 0.5); visual.add(maw); // silent scream
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), eyeMat); eye.position.set(sx * 0.09, 2.3, -0.17); visual.add(eye);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 1.25, 4, 8), this.bodyMat); arm.position.set(sx * 0.3, 1.2, 0); visual.add(arm);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 1.0, 4, 8), this.bodyMat); leg.position.set(sx * 0.12, 0.5, 0); visual.add(leg);
    }
    this.group.add(bakeByMaterial(visual));

    this.headMinY = 2.0; // the head sits at ~2.25
    this.hitMesh = invisibleHitbox(this, 0.4, 1.7, 1.25); // full-height (legs → head), hittable while frozen
    this.group.add(this.hitMesh);
    ctx.hittables.push(this.hitMesh);

    this.group.position.set(position.x, 0, position.z);
    ctx.scene.add(this.group);
  }

  takeDamage(amount, point, dir) {
    if (this.dead) return;
    this.health -= amount;
    this._flash = 0.08;
    this.bodyMat.emissive.setHex(0x552200);
    if (dir) {
      const hl = Math.hypot(dir.x, dir.z) || 1;
      this._knockVel.x += (dir.x / hl) * this.knockback;
      this._knockVel.z += (dir.z / hl) * this.knockback;
    }
    if (this.health <= 0) this._die();
  }

  update(dt, players) {
    if (this.dead) return;
    if (this._flash > 0) { this._flash -= dt; if (this._flash <= 0) this.bodyMat.emissive.setHex(0x000000); }
    const pos = this.group.position;
    const { nearest, nd } = nearestLiving(players, pos);
    if (!nearest) { this._seen = false; return; }

    this._face(nearest.body.position.x - pos.x, nearest.body.position.z - pos.z); // always watching you
    this._losTimer -= dt; // throttled line-of-sight check (grid LoS is cheap, but no need every frame)
    if (this._losTimer <= 0) { this._seen = seenByAny(pos, players, this.ctx.level, this.seeRange, this.coneCos); this._losTimer = 0.1; }
    const seen = this._seen;
    this.attackTimer -= dt;

    if (seen) {
      // Frozen. If stared at point-blank, edge backwards so it can't be trivially
      // stun-locked at the muzzle (you have to chase it down — turning away is fatal).
      if (nd < 3.2) this._moveToward(2 * pos.x - nearest.body.position.x, 2 * pos.z - nearest.body.position.z, 1.3, dt);
    } else if (nd <= this.attackRange) {
      if (this.attackTimer <= 0) {
        this.attackTimer = this.attackCooldown;
        const ax = nearest.body.position.x - pos.x, az = nearest.body.position.z - pos.z;
        const al = Math.hypot(ax, az) || 1;
        nearest.takeDamage(this.damage, null, { x: ax / al, z: az / al });
        this.ctx.effects.blood(nearest.body.position.clone().setY(1.1));
        this.ctx.audio?.monsterHit?.();
        this.ctx.audio?.growl?.();
        this.ctx.onDamage?.({ amount: this.damage, point: nearest.body.position.clone().setY(1.4), attacker: this, target: nearest });
      }
    } else {
      this._moveToward(nearest.body.position.x, nearest.body.position.z, this.unseenSpeed, dt); // rush in
    }

    this._applyKnockback(dt);
    const c = this.ctx.level.collide(pos.x, pos.z, 0.4);
    pos.x = c.x; pos.z = c.z;
    // Statue-still while watched; only breathes/bobs when it can move (unseen).
    if (seen) { this.group.position.y = 0; }
    else { this._bob += dt * 3; this.group.position.y = Math.abs(Math.sin(this._bob)) * 0.03; }
  }

  _moveToward(tx, tz, speed, dt) {
    const pos = this.group.position;
    let dx = tx - pos.x, dz = tz - pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.001) { dx /= d; dz /= d; pos.x += dx * speed * dt; pos.z += dz * speed * dt; }
  }
  _face(dx, dz) { if (dx || dz) this.group.rotation.y = Math.atan2(-dx, -dz); }
  _applyKnockback(dt) {
    const pos = this.group.position;
    if (!this._knockVel.x && !this._knockVel.z) return;
    pos.x += this._knockVel.x * dt; pos.z += this._knockVel.z * dt;
    const decay = Math.max(0, 1 - dt * 10);
    this._knockVel.x *= decay; this._knockVel.z *= decay;
    if (Math.abs(this._knockVel.x) < 0.01) this._knockVel.x = 0;
    if (Math.abs(this._knockVel.z) < 0.01) this._knockVel.z = 0;
  }

  _die() {
    this.dead = true;
    const i = this.ctx.hittables.indexOf(this.hitMesh);
    if (i >= 0) this.ctx.hittables.splice(i, 1);
    this.ctx.effects.blood(this.group.position.clone().setY(1.2));
    this.ctx.audio?.monsterDie?.();
    this.ctx.audio?.killConfirm?.();
    this.ctx.scene.remove(this.group);
  }
}

// ===================== CORPSE AMBUSHER =====================
// Lies perfectly still — identical to a decoration corpse — then SPRINGS UP with a
// scare sting when a player gets close, or passes nearby without looking at it.
// Shooting the "corpse" also wakes it. At most one per stage.
export class CorpseAmbusher {
  constructor(ctx, position) {
    this.ctx = ctx;
    this.kind = 'corpse';
    this.dead = false;
    this.risen = false;
    this.health = 80; this.maxHealth = 80;
    this.attackTimer = 0; this._flash = 0; this._knockVel = { x: 0, z: 0 };
    this._riseAnim = 0;
    this.speed = 4.7; this.damage = 16; this.attackRange = 1.9; this.attackCooldown = 1.1; this.knockback = 3.0;

    this.group = new THREE.Group();
    this.disguise = makeBody();                 // looks exactly like the decoration corpses
    this.group.add(this.disguise);
    this.risenForm = this._buildRisen();        // hidden until it springs
    this.risenForm.visible = false;
    this.group.add(this.risenForm);

    this.headMinY = 1.4;                         // headshots only land once it's standing
    this.hitMesh = invisibleHitbox(this, 0.5, 1.0, 0.7); // covers the lying body AND the risen form
    this.group.add(this.hitMesh);
    ctx.hittables.push(this.hitMesh);

    this.group.position.set(position.x, 0, position.z);
    this.group.rotation.y = Math.random() * Math.PI * 2; // a corpse lies at any angle
    ctx.scene.add(this.group);
  }

  _buildRisen() { // a pallid, hunched, reanimated corpse with glowing eyes + clawing arms
    const g = new THREE.Group();
    const flesh = new THREE.MeshStandardMaterial({ color: 0x6a5848, roughness: 0.96 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x241c20, roughness: 0.96 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffcf3a, emissive: 0xffae00, emissiveIntensity: 2.6 });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.85, 6, 10), dark); torso.position.y = 0.95; torso.rotation.x = 0.18; g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), flesh); head.position.set(0, 1.58, 0.1); head.scale.set(1, 1.1, 0.95); g.add(head);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: 0x0a0506, roughness: 1 }));
    jaw.position.set(0, 1.46, -0.1); jaw.scale.set(0.7, 1.3, 0.5); g.add(jaw); // gaping mouth
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), eyeMat); eye.position.set(sx * 0.08, 1.62, -0.06); g.add(eye);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.8, 4, 8), dark); arm.position.set(sx * 0.33, 1.0, 0.16); arm.rotation.x = -0.8; g.add(arm);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.8, 4, 8), dark); leg.position.set(sx * 0.13, 0.45, 0); g.add(leg);
    }
    return g;
  }

  takeDamage(amount, point, dir) {
    if (this.dead) return;
    if (!this.risen) this._springUp(); // shooting the "corpse" wakes it
    this.health -= amount;
    this._flash = 0.08;
    if (dir) { const hl = Math.hypot(dir.x, dir.z) || 1; this._knockVel.x += (dir.x / hl) * this.knockback; this._knockVel.z += (dir.z / hl) * this.knockback; }
    if (this.health <= 0) this._die();
  }

  _springUp() {
    if (this.risen) return;
    this.risen = true;
    this.disguise.visible = false;
    this.risenForm.visible = true;
    this._riseAnim = 0.35; // a quick stand-up jolt
    this.ctx.audio?.sting?.();
    this.ctx.audio?.growl?.();
  }

  update(dt, players) {
    if (this.dead) return;
    if (this._flash > 0) this._flash -= dt;
    const pos = this.group.position;
    const { nearest, nd } = nearestLiving(players, pos);
    if (!nearest) return;

    if (!this.risen) {
      // Spring when right on top of it, OR nearby while it's not being looked at
      // (you walked past / turned your back). Otherwise lie perfectly still.
      const seen = seenByAny(pos, players, this.ctx.level, 30, Math.cos(1.0));
      if (nd < 2.0 || (nd < 3.8 && !seen)) this._springUp();
      return;
    }

    // Risen: a fast rusher that lunges and claws.
    this.attackTimer -= dt;
    if (nd <= this.attackRange) {
      this._face(nearest.body.position.x - pos.x, nearest.body.position.z - pos.z);
      if (this.attackTimer <= 0) {
        this.attackTimer = this.attackCooldown;
        const ax = nearest.body.position.x - pos.x, az = nearest.body.position.z - pos.z;
        const al = Math.hypot(ax, az) || 1;
        nearest.takeDamage(this.damage, null, { x: ax / al, z: az / al });
        this.ctx.effects.blood(nearest.body.position.clone().setY(1.1));
        this.ctx.audio?.monsterHit?.();
        this.ctx.onDamage?.({ amount: this.damage, point: nearest.body.position.clone().setY(1.4), attacker: this, target: nearest });
      }
    } else {
      this._moveToward(nearest.body.position.x, nearest.body.position.z, this.speed, dt);
    }

    if (this._riseAnim > 0) { this._riseAnim -= dt; this.risenForm.scale.setScalar(1 + Math.max(0, this._riseAnim) * 0.8); } // spring-up pop
    else this.risenForm.scale.setScalar(1);

    this._applyKnockback(dt);
    const c = this.ctx.level.collide(pos.x, pos.z, 0.45);
    pos.x = c.x; pos.z = c.z;
  }

  _moveToward(tx, tz, speed, dt) {
    const pos = this.group.position;
    let dx = tx - pos.x, dz = tz - pos.z; const d = Math.hypot(dx, dz);
    if (d > 0.001) { dx /= d; dz /= d; pos.x += dx * speed * dt; pos.z += dz * speed * dt; this._face(dx, dz); }
  }
  _face(dx, dz) { if (dx || dz) this.group.rotation.y = Math.atan2(-dx, -dz); }
  _applyKnockback(dt) {
    const pos = this.group.position;
    if (!this._knockVel.x && !this._knockVel.z) return;
    pos.x += this._knockVel.x * dt; pos.z += this._knockVel.z * dt;
    const decay = Math.max(0, 1 - dt * 10);
    this._knockVel.x *= decay; this._knockVel.z *= decay;
    if (Math.abs(this._knockVel.x) < 0.01) this._knockVel.x = 0;
    if (Math.abs(this._knockVel.z) < 0.01) this._knockVel.z = 0;
  }
  _die() {
    this.dead = true;
    const i = this.ctx.hittables.indexOf(this.hitMesh);
    if (i >= 0) this.ctx.hittables.splice(i, 1);
    this.ctx.effects.blood(this.group.position.clone().setY(1.0));
    this.ctx.audio?.monsterDie?.();
    this.ctx.audio?.killConfirm?.();
    this.ctx.scene.remove(this.group);
  }
}
