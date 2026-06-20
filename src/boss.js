// boss.js — the final boss "Tung Tung Tung Sahur": a towering original wooden
// log-bodied figure with a carved screaming face, glowing eyes and a baseball
// bat. Duck-typed like a monster (update/takeDamage/.dead/.hitMesh/.group/.kind)
// so it lives in the MonsterManager list, plus health/maxHealth for the HUD bar
// and a state machine with three TELEGRAPHED attacks. One boss; fine unbaked.
import * as THREE from 'three';
import { segment, bakeByMaterial } from './monsterutil.js';

const rand = (a, b) => a + Math.random() * (b - a);

// Each attack: windup (telegraph) -> active -> recover, with a danger radius.
// pound radius 7 + a 1.6s windup so it's escapable on foot (walk 5m/s x 1.6 = 8m).
const ATTACKS = {
  slam:   { telegraph: 0.95, active: 0.5, recover: 0.8, radius: 6.0, damage: 26, front: true },
  charge: { telegraph: 1.15, active: 1.3, recover: 1.0, speed: 11, damage: 24, hitR: 2.1 },
  pound:  { telegraph: 1.6, active: 0.55, recover: 1.2, radius: 7.0, damage: 32 },
};

function nearestLiving(players, pos) {
  let nearest = null, nd = Infinity;
  for (const p of players) {
    if (p.downed) continue;
    const d = Math.hypot(p.body.position.x - pos.x, p.body.position.z - pos.z);
    if (d < nd) { nd = d; nearest = p; }
  }
  return { nearest, nd };
}

export class Boss {
  constructor(ctx, position, hp = 2400) {
    this.ctx = ctx; // { scene, level, hittables, effects, audio, onDamage, onDefeated }
    this.kind = 'boss';
    this.dead = false;
    this.health = hp; this.maxHealth = hp; // scaled by player count in main.js
    this.name = 'TUNG TUNG TUNG SAHUR';
    this._flash = 0; this._hitRecoil = 0;
    this._bob = 0; this._eyeT = 0;
    this.walkSpeed = 2.3;

    this.state = 'intro';
    this._introT = 3.0;     // dramatic reveal before the music + attacks
    this.stateT = 0;        // idle/recover timer
    this.atkT = 0;          // telegraph/active timer
    this.attack = null;
    this._charge = { x: 0, z: 0, hit: false };
    this._swing = 0;        // bat-swing animation phase

    this.group = new THREE.Group();
    this._build();
    this.group.position.set(position.x, 0, position.z);
    ctx.scene.add(this.group);
    ctx.hittables.push(this.hitMesh);
  }

  _build() {
    const wood = new THREE.MeshStandardMaterial({ color: 0x6e4622, roughness: 0.85 });
    const woodDark = new THREE.MeshStandardMaterial({ color: 0x402a14, roughness: 0.9 });
    this.wood = wood; // hit-flash target
    this._eyeMat = new THREE.MeshStandardMaterial({ color: 0xffc23a, emissive: 0xff8c00, emissiveIntensity: 2.6, roughness: 0.4 });
    const white = new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 0.6 });
    const black = new THREE.MeshStandardMaterial({ color: 0x140a04, roughness: 1 });

    // STATIC body — one tall wooden log (skirt + trunk + rounded head) + carved
    // face + stick legs. Built into a group then BAKED to ~1 mesh per material
    // (cheap for 3 split-screen views); the materials are reused so the eye glow
    // and hit-flash still animate. Front faces -z.
    const s = new THREE.Group();
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.95, 0.85, 14), wood); skirt.position.y = 0.42; s.add(skirt);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.8, 2.3, 14), wood); trunk.position.y = 1.65; s.add(trunk);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 12), wood); head.position.y = 2.78; head.scale.set(1, 0.85, 1); s.add(head);
    for (const sx of [-1, 1]) {
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), white); sclera.position.set(sx * 0.24, 2.52, -0.5); s.add(sclera);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), this._eyeMat); iris.position.set(sx * 0.24, 2.52, -0.63); s.add(iris);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.09), woodDark); brow.position.set(sx * 0.24, 2.7, -0.52); brow.rotation.z = sx * 0.5; s.add(brow); // angry V
    }
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.3, 0.12), black); mouth.position.set(0, 2.1, -0.56); s.add(mouth); // screaming
    for (let k = 0; k < 4; k++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.04), white); t.position.set(-0.18 + k * 0.12, 2.21, -0.61); s.add(t); }
    for (const sx of [-1, 1]) {
      s.add(segment({ x: sx * 0.34, y: 0.55, z: 0 }, { x: sx * 0.46, y: 0.3, z: 0.05 }, 0.1, woodDark));
      s.add(segment({ x: sx * 0.46, y: 0.3, z: 0.05 }, { x: sx * 0.52, y: 0, z: 0.12 }, 0.09, woodDark));
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.42), woodDark); foot.position.set(sx * 0.52, 0.06, 0.18); s.add(foot);
    }
    this.group.add(bakeByMaterial(s));

    // Arms + bat on a LIVE rig pivoted at the shoulders so it can swing.
    this.armRig = new THREE.Group(); this.armRig.position.set(0, 2.15, -0.1); this.group.add(this.armRig);
    const grip = { x: 0.18, y: -0.35, z: -0.55 };
    for (const sx of [-1, 1]) this.armRig.add(segment({ x: sx * 0.55, y: 0, z: 0.05 }, grip, 0.11, wood));
    const bat = new THREE.Group();
    bat.add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.17, 2.1, 12), woodDark)); // tapered barrel
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 10), woodDark); knob.position.y = -1.05; bat.add(knob);
    bat.position.set(grip.x, grip.y + 0.9, grip.z); bat.rotation.set(-0.5, 0, -0.25); // cocked over the shoulder
    this.armRig.add(bat);

    // Invisible full-height hit collider (raycastable even while .visible=false, so
    // it costs no draw call). No headshot zone — the whole 3m boss is one target.
    this.hitMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.78, 2.0, 4, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
    );
    this.hitMesh.position.y = 1.5; this.hitMesh.visible = false; this.hitMesh.userData.target = this;
    this.group.add(this.hitMesh);

    // --- Telegraph + shockwave decals (reused per attack) ---
    this.tele = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.0, 40),
      new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    this.tele.rotation.x = -Math.PI / 2; this.tele.position.y = 0.05; this.tele.renderOrder = 2; this.group.add(this.tele);
    this.shock = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.4, 40),
      new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shock.rotation.x = -Math.PI / 2; this.shock.position.y = 0.06; this.shock.visible = false; this.group.add(this.shock);
    this._shockT = 0; this._shockMax = 1;
  }

  takeDamage(amount, point, dir) {
    if (this.dead || this.state === 'intro') return; // invulnerable during the reveal
    this.health -= amount;
    this._flash = 0.07; this._hitRecoil = 0.4;
    this.wood.emissive.setHex(0x551800);
    if (this.health <= 0) this._die();
  }

  update(dt, players) {
    if (this.dead) return;
    if (this._flash > 0) { this._flash -= dt; if (this._flash <= 0) this.wood.emissive.setHex(0x000000); }
    this._eyeT += dt;
    this._eyeMat.emissiveIntensity = 2.2 + Math.sin(this._eyeT * 5) * 0.5; // smouldering eyes
    const pos = this.group.position;

    if (this.state === 'intro') { this._intro(dt); return; }

    const { nearest, nd } = nearestLiving(players, pos);
    if (nearest && this.state !== 'attack') this._face(nearest.body.position.x - pos.x, nearest.body.position.z - pos.z);

    if (this.state === 'idle') {
      if (nearest && nd > 4) this._moveToward(nearest.body.position.x, nearest.body.position.z, this.walkSpeed, dt);
      this.stateT -= dt;
      if (this.stateT <= 0 && nearest) this._chooseAttack(nd);
    } else if (this.state === 'telegraph') {
      this.atkT -= dt;
      this._animTelegraph();
      if (this.atkT <= 0) this._execute(players, nearest);
    } else if (this.state === 'attack') {
      this.atkT -= dt;
      this._animAttack(dt, players);
      if (this.atkT <= 0) { this.state = 'recover'; this.stateT = ATTACKS[this.attack].recover; this.tele.material.opacity = 0; this._swing = 0; }
    } else if (this.state === 'recover') {
      this.stateT -= dt;
      this._swing = Math.max(0, this._swing - dt * 2);
      if (this.stateT <= 0) { this.state = 'idle'; this.stateT = rand(0.5, 1.3); }
    }

    // Bat swing + idle sway, lean recoil, shockwave, arena clamp.
    this.armRig.rotation.x = -1.0 * Math.sin(Math.min(1, this._swing) * Math.PI) - (this.state === 'telegraph' ? 0.3 : 0);
    this._bob += dt * 2;
    this.group.position.y = Math.abs(Math.sin(this._bob)) * 0.04 - Math.max(0, this._hitRecoil) * 0.1;
    if (this._hitRecoil > 0) this._hitRecoil -= dt * 3;
    this._animShock(dt);
    const c = this.ctx.level.collide(pos.x, pos.z, 0.85);
    pos.x = c.x; pos.z = c.z;
  }

  _intro(dt) {
    this._introT -= dt;
    this.armRig.rotation.x = -1.4 + Math.sin(this._introT * 4) * 0.1; // bat raised, looming
    this.group.position.y = Math.abs(Math.sin(this._introT * 6)) * 0.06;
    if (this._introT <= 0) { this.state = 'idle'; this.stateT = 0.8; this.ctx.audio?.bossMusic?.(); }
  }

  _chooseAttack(nd) {
    const r = Math.random();
    this.attack = nd < 6 ? (r < 0.55 ? 'slam' : 'pound') : (r < 0.6 ? 'charge' : 'pound');
    this.state = 'telegraph';
    this.atkT = ATTACKS[this.attack].telegraph;
    this.ctx.audio?.growl?.();
  }

  // The decal is a CHILD of the (rotated) boss group, so positions are LOCAL:
  // local -z is the boss's forward, which matches where each attack lands.
  _animTelegraph() {
    const a = ATTACKS[this.attack];
    const k = 1 - this.atkT / a.telegraph; // 0 -> 1 over the windup
    this.tele.material.opacity = 0.3 + 0.4 * k + (k > 0.8 ? Math.abs(Math.sin(k * 50)) * 0.25 : 0); // brighten + flash before the strike
    if (this.attack === 'charge') {
      const len = a.speed * a.active; // a lane stretching ahead in the charge direction
      this.tele.scale.set(a.hitR, len * 0.5, 1); // width matches the actual contact radius
      this.tele.position.set(0, 0.05, -(len / 2 + 1));
    } else {
      const radius = a.radius * (0.45 + 0.55 * k);
      this.tele.scale.set(radius, radius, 1);
      this.tele.position.set(0, 0.05, this.attack === 'slam' ? -2.6 : 0); // slam zone ahead; pound under the boss
    }
  }

  _execute(players, nearest) {
    const a = ATTACKS[this.attack];
    this.state = 'attack'; this.atkT = a.active;
    this.tele.material.opacity = 0;
    if (this.attack === 'charge') {
      const t = nearest || nearestLiving(players, this.group.position).nearest;
      if (!t) { this.state = 'recover'; this.stateT = a.recover; this.tele.material.opacity = 0; return; } // nobody to charge
      let dx = t.body.position.x - this.group.position.x, dz = t.body.position.z - this.group.position.z; const d = Math.hypot(dx, dz) || 1;
      this._charge = { x: dx / d, z: dz / d, hit: false };
      this.ctx.audio?.growl?.();
    } else { // slam / pound: a single AoE hit at impact, centred where the telegraph showed
      this._swing = 1;
      const fwd = this.attack === 'slam' ? 2.6 : 0, yaw = this.group.rotation.y;
      this._spawnShock(this.attack === 'pound' ? a.radius : a.radius * 0.85, fwd);
      this.ctx.audio?.monsterHit?.();
      const cx = this.group.position.x - Math.sin(yaw) * fwd; // boss + forward*fwd (local -z)
      const cz = this.group.position.z - Math.cos(yaw) * fwd;
      for (const p of players) {
        if (p.downed) continue;
        if (Math.hypot(p.body.position.x - cx, p.body.position.z - cz) <= a.radius) this._hitPlayer(p, a.damage);
      }
    }
  }

  _animAttack(dt, players) {
    if (this.attack === 'charge') {
      const a = ATTACKS.charge, pos = this.group.position;
      pos.x += this._charge.x * a.speed * dt; pos.z += this._charge.z * a.speed * dt;
      if (!this._charge.hit) for (const p of players) {
        if (p.downed) continue;
        if (Math.hypot(p.body.position.x - pos.x, p.body.position.z - pos.z) <= a.hitR) { this._hitPlayer(p, a.damage); this._charge.hit = true; break; }
      }
    } else {
      this._swing = Math.min(1, this._swing + dt * 4); // follow-through
    }
  }

  _hitPlayer(p, dmg) {
    const dx = p.body.position.x - this.group.position.x, dz = p.body.position.z - this.group.position.z, d = Math.hypot(dx, dz) || 1;
    p.takeDamage(dmg, null, { x: dx / d, z: dz / d });
    this.ctx.effects.blood(p.body.position.clone().setY(1.1));
    this.ctx.onDamage?.({ amount: dmg, point: p.body.position.clone().setY(1.4), attacker: this, target: p });
  }

  _spawnShock(radius, fwd = 0) { this.shock.visible = true; this._shockT = 0.45; this._shockMax = radius; this.shock.position.set(0, 0.06, -fwd); }
  _animShock(dt) {
    if (!this.shock.visible) return;
    this._shockT -= dt;
    if (this._shockT <= 0) { this.shock.visible = false; this.shock.material.opacity = 0; return; }
    const k = 1 - this._shockT / 0.45;
    this.shock.scale.set(this._shockMax * k, this._shockMax * k, 1);
    this.shock.material.opacity = 0.7 * (1 - k);
  }

  _moveToward(tx, tz, speed, dt) {
    const pos = this.group.position;
    let dx = tx - pos.x, dz = tz - pos.z; const d = Math.hypot(dx, dz);
    if (d > 0.001) { pos.x += (dx / d) * speed * dt; pos.z += (dz / d) * speed * dt; }
  }
  _face(dx, dz) { if (dx || dz) this.group.rotation.y = Math.atan2(-dx, -dz); }

  _die() {
    this.dead = true;
    const i = this.ctx.hittables.indexOf(this.hitMesh);
    if (i >= 0) this.ctx.hittables.splice(i, 1);
    this.ctx.audio?.stopBossMusic?.();
    this.ctx.audio?.monsterDie?.();
    this.ctx.effects.blood(this.group.position.clone().setY(1.5));
    this.ctx.scene.remove(this.group);
    this.ctx.onDefeated?.();
  }
}
