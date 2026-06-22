// boss.js — the final boss "Tung Tung Tung Sahur": a TOWERING (~5.7 m) corrupted
// wooden log-figure with a screaming carved face, big glowing eyes, glowing cracks
// and a nail-studded bat. Duck-typed like a monster (update/takeDamage/.dead/
// .hitMesh/.group/.kind) so it lives in the MonsterManager list, plus health/
// maxHealth for the HUD bar and a state machine with FIVE telegraphed attacks.
// It's held in an 'intro' looming pose until beginFight() — main.js plays the
// reveal cutscene first, then starts the music and turns the boss loose.
import * as THREE from 'three';
import { segment, bakeByMaterial, disposeGroup } from './monsterutil.js';

const rand = (a, b) => a + Math.random() * (b - a);

// Charred-bark body texture (cached + reused across boss instances — never disposed,
// like a shared asset; sRGB, tiled, crisp). The orange lava-cracks in the image also
// drive the emissive so they GLOW; the burnt-black bark stays dark.
let _barkTex = null;
function barkTexture() {
  if (_barkTex) return _barkTex;
  _barkTex = new THREE.TextureLoader().load('/textures/boss_bark.jpg');
  _barkTex.colorSpace = THREE.SRGBColorSpace;
  _barkTex.wrapS = _barkTex.wrapT = THREE.RepeatWrapping;
  _barkTex.repeat.set(2.5, 2);
  _barkTex.anisotropy = 16;     // clamped to the GPU's real max by three
  _barkTex.generateMipmaps = true;
  return _barkTex;
}

// Each attack: windup (telegraph) -> active -> recover. Bigger + harder than the
// first pass; all stay telegraphed so they're dodgeable on foot (walk 5 m/s):
//   pound has a 1.5s windup x 5 = 7.5m of run vs its 9m radius, etc.
const ATTACKS = {
  slam:    { telegraph: 0.95, active: 0.5,  recover: 0.75, radius: 7.5, damage: 38, front: true },
  charge:  { telegraph: 1.15, active: 1.35, recover: 0.9,  speed: 13, damage: 42, hitR: 2.8 },
  pound:   { telegraph: 1.7,  active: 0.55, recover: 1.0,  radius: 8.5, damage: 50 }, // longer windup → dodgeable on foot
  summon:  { telegraph: 1.5,  active: 0.45, recover: 1.6,  count: 4 },                       // calls in a WAVE of tough adds
  barrage: { telegraph: 1.7,  active: 1.7,  recover: 1.2,  strikes: 6, radius: 3.2, damage: 26 }, // raining AoE strikes
};

const WAVE_INTERVAL = 16; // he calls a fresh wave at least this often (shrinks as he rages)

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
  constructor(ctx, position, hp = 3200) {
    this.ctx = ctx; // { scene, level, hittables, effects, audio, onDamage, onDefeated, onSummon }
    this.kind = 'boss';
    this.dead = false;
    this.health = hp; this.maxHealth = hp;
    this.name = 'TUNG TUNG TUNG SAHUR';
    this._flash = 0; this._hitRecoil = 0;
    this._bob = 0; this._eyeT = 0;
    this.walkSpeed = 2.6;

    this.state = 'intro';   // looms in place until beginFight()
    this.stateT = 0;        // idle/recover timer
    this.atkT = 0;          // telegraph/active timer
    this.attack = null;
    this._charge = { x: 0, z: 0, hit: false };
    this._swing = 0;        // bat-swing animation phase
    this._introSway = 0;
    this._waveT = 0;        // countdown to the next forced summon WAVE
    this._phase = 0;        // 0/1/2 — escalates as he crosses 2/3 and 1/3 HP

    this.group = new THREE.Group();
    this.fx = new THREE.Group(); ctx.scene.add(this.fx); // WORLD-space attack decals (summon/barrage)
    this._build();
    this.group.position.set(position.x, 0, position.z);
    this.group.rotation.y = Math.PI; // carved face (local -z) points toward the approaching players (+z)
    ctx.scene.add(this.group);
    ctx.hittables.push(this.hitMesh);

    // Reusable ground-target rings + an expand timer, for summon/barrage.
    this._markers = [];
    for (let i = 0; i < 6; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.0, 36),
        new THREE.MeshBasicMaterial({ color: 0xff3018, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.visible = false; ring.renderOrder = 2;
      this.fx.add(ring);
      this._markers.push({ ring, x: 0, z: 0, strikeT: 0, det: false });
    }
    this._activeMarks = 0;
  }

  _build() {
    // Charred-bark body: the photo IS the wood AND the glowing lava cracks (used as
    // emissiveMap, so the orange cracks glow while the burnt-black bark stays dark).
    // One material on the log body + arms; the bat/legs/brows keep plain dark wood.
    const bark = barkTexture();
    const wood = new THREE.MeshStandardMaterial({ map: bark, emissiveMap: bark, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.95 });
    const woodDark = new THREE.MeshStandardMaterial({ color: 0x2c1c0c, roughness: 0.92 });
    this.wood = wood; // body material + hit-flash target
    this._eyeMat = new THREE.MeshStandardMaterial({ color: 0xffae3a, emissive: 0xff5a00, emissiveIntensity: 3.0, roughness: 0.4 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe6dccb, roughness: 0.6 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0a0503, roughness: 1 });

    // STATIC body — a towering wooden log (skirt + trunk + rounded head) + a carved
    // SCREAMING face + glowing cracks + stick legs. Built into a group then BAKED to
    // ~1 mesh per material (cheap for split-screen); materials are reused so the eye
    // glow + hit-flash still animate. Front faces -z. ~5.7 m tall.
    const s = new THREE.Group();
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.55, 1.4, 16), wood); skirt.position.y = 0.7; s.add(skirt);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.3, 3.7, 16), wood); trunk.position.y = 2.7; s.add(trunk);
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.0, 18, 14), wood); head.position.y = 4.7; head.scale.set(1, 0.92, 1); s.add(head);
    for (const sx of [-1, 1]) {
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 12), white); sclera.position.set(sx * 0.42, 4.55, -0.82); s.add(sclera);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), this._eyeMat); iris.position.set(sx * 0.42, 4.52, -1.02); s.add(iris);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.16), woodDark); brow.position.set(sx * 0.42, 4.86, -0.86); brow.rotation.z = sx * 0.62; s.add(brow); // angry V
    }
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.62, 0.22), black); mouth.position.set(0, 3.75, -0.92); s.add(mouth); // screaming maw
    for (let k = 0; k < 6; k++) { // jagged top + bottom teeth
      const tw = 0.12;
      const tt = new THREE.Mesh(new THREE.ConeGeometry(tw, 0.22, 4), white); tt.position.set(-0.4 + k * 0.16, 3.96, -1.0); tt.rotation.x = Math.PI; s.add(tt);
      const tb = new THREE.Mesh(new THREE.ConeGeometry(tw, 0.22, 4), white); tb.position.set(-0.4 + k * 0.16, 3.54, -1.0); s.add(tb);
    }
    for (const sx of [-1, 1]) { // stick legs + big feet
      s.add(segment({ x: sx * 0.55, y: 0.9, z: 0 }, { x: sx * 0.72, y: 0.5, z: 0.08 }, 0.16, woodDark));
      s.add(segment({ x: sx * 0.72, y: 0.5, z: 0.08 }, { x: sx * 0.82, y: 0, z: 0.2 }, 0.14, woodDark));
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.7), woodDark); foot.position.set(sx * 0.82, 0.1, 0.32); s.add(foot);
    }
    this.group.add(bakeByMaterial(s));

    // Arms + a nail-studded bat on a LIVE rig pivoted at the shoulders so it swings.
    this.armRig = new THREE.Group(); this.armRig.position.set(0, 3.5, -0.15); this.group.add(this.armRig);
    const grip = { x: 0.3, y: -0.6, z: -0.9 };
    for (const sx of [-1, 1]) this.armRig.add(segment({ x: sx * 0.9, y: 0, z: 0.08 }, grip, 0.18, wood));
    const bat = new THREE.Group();
    bat.add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.28, 3.4, 12), woodDark)); // tapered barrel
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 10), woodDark); knob.position.y = -1.7; bat.add(knob);
    const nailMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.3 });
    for (let k = 0; k < 7; k++) { // nails sticking out of the head of the bat
      const ang = (k / 7) * Math.PI * 2, y = 0.8 + (k % 3) * 0.35;
      const nail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.01, 0.34, 5), nailMat);
      nail.position.set(Math.cos(ang) * 0.26, y, Math.sin(ang) * 0.26);
      nail.rotation.z = Math.PI / 2; nail.rotation.y = -ang; bat.add(nail);
    }
    // Held in the hands (handle at the grip) and angled head-DOWN and out to his RIGHT
    // side, so the whole club hangs low beside him instead of clipping into his face.
    // The handle sits right in the hands (~y2.9); the spiked head hangs down-right
    // (~x2.6, y1.2), and the knob — the nearest part to the head — sits at ~y3.1, still
    // below the teeth (~y3.5+). Hanging SIDEWAYS (rotated about Z, not up about X) keeps
    // it clear of the face through the telegraph/swing too, which only tilt about X.
    bat.position.set(1.35, -1.37, -0.9); bat.rotation.set(0, 0, -2.2);
    this.armRig.add(bat);

    // Invisible full-height hit collider (raycastable while .visible=false → no draw
    // call). No headshot zone — the whole towering boss is one big target.
    this.hitMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(1.25, 3.6, 4, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
    );
    this.hitMesh.position.y = 2.6; this.hitMesh.visible = false; this.hitMesh.userData.target = this;
    this.group.add(this.hitMesh);

    // --- Telegraph + shockwave decals for slam/charge/pound (LOCAL to the boss). ---
    this.tele = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.0, 44),
      new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    this.tele.rotation.x = -Math.PI / 2; this.tele.position.y = 0.05; this.tele.renderOrder = 2; this.group.add(this.tele);
    this.shock = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.4, 44),
      new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shock.rotation.x = -Math.PI / 2; this.shock.position.y = 0.06; this.shock.visible = false; this.group.add(this.shock);
    this._shockT = 0; this._shockMax = 1;
  }

  // Called by main.js when the intro cutscene ends — the fight begins.
  beginFight() { if (this.state === 'intro') { this.state = 'idle'; this.stateT = 0.7; this._waveT = 5; } } // first wave ~5 s in

  takeDamage(amount, point, dir) {
    if (this.dead || this.state === 'intro') return; // invulnerable during the reveal
    this.health -= amount;
    this._flash = 1; this._hitRecoil = 0.4; // flare the bark glow on hit (decayed in update)
    // Phase beats: crossing 2/3 then 1/3 HP, he ROARS and calls a wave immediately —
    // a clear climax escalation toward the kill.
    const frac = this.health / this.maxHealth;
    if ((this._phase === 0 && frac <= 0.66) || (this._phase === 1 && frac <= 0.33)) {
      this._phase++; this._waveT = 0; // force a wave at the next opening
      this.ctx.audio?.sting?.(); this.ctx.audio?.growl?.();
    }
    if (this.health <= 0) this._die();
  }

  update(dt, players) {
    if (this.dead) return;
    if (this._flash > 0) this._flash -= dt * 5; // hit flare decays (folded into the bark emissive below)
    this._eyeT += dt;
    this._eyeMat.emissiveIntensity = 2.6 + Math.sin(this._eyeT * 5) * 0.6;            // smouldering eyes
    this.wood.emissiveIntensity = 1.1 + Math.sin(this._eyeT * 3) * 0.3 + Math.max(0, this._flash) * 2.4; // glowing bark lava-cracks + hit flare
    const pos = this.group.position;

    if (this.state === 'intro') { this._intro(dt); this._animMarkers(dt); return; }
    this._waveT -= dt; // wave clock ticks in REAL time, checked when he next returns to idle

    const { nearest, nd } = nearestLiving(players, pos);
    if (nearest && this.state !== 'attack') this._face(nearest.body.position.x - pos.x, nearest.body.position.z - pos.z);

    if (this.state === 'idle') {
      if (nearest && nd > 5) this._moveToward(nearest.body.position.x, nearest.body.position.z, this.walkSpeed, dt);
      this.stateT -= dt;
      // A wave is overdue → force a summon; otherwise pick an attack normally.
      if (this.stateT <= 0 && nearest) this._chooseAttack(nd, players, this._waveT <= 0 ? 'summon' : null);
    } else if (this.state === 'telegraph') {
      this.atkT -= dt;
      this._animTelegraph();
      if (this.atkT <= 0) this._execute(players, nearest);
    } else if (this.state === 'attack') {
      this.atkT -= dt;
      this._animAttack(dt, players);
      if (this.atkT <= 0) { this.state = 'recover'; this.stateT = ATTACKS[this.attack].recover; this.tele.material.opacity = 0; this._swing = 0; this._hideMarkers(); }
    } else if (this.state === 'recover') {
      this.stateT -= dt;
      this._swing = Math.max(0, this._swing - dt * 2);
      // The lower his HP, the less he rests between attacks (down to ~40% the pause).
      if (this.stateT <= 0) { this.state = 'idle'; this.stateT = rand(0.5, 1.2) * (0.6 + 0.4 * this.health / this.maxHealth); }
    }

    // Bat swing + idle sway, lean recoil, shockwave, marker fx, arena clamp.
    this.armRig.rotation.x = -1.0 * Math.sin(Math.min(1, this._swing) * Math.PI) - (this.state === 'telegraph' ? 0.3 : 0);
    this._bob += dt * 2;
    this.group.position.y = Math.abs(Math.sin(this._bob)) * 0.05 - Math.max(0, this._hitRecoil) * 0.12;
    if (this._hitRecoil > 0) this._hitRecoil -= dt * 3;
    this._animShock(dt);
    this._animMarkers(dt);
    const c = this.ctx.level.collide(pos.x, pos.z, 1.25);
    pos.x = c.x; pos.z = c.z;
  }

  _intro(dt) {
    // Loom: raise the bat high, sway menacingly, until beginFight() flips the state.
    this._introSway += dt;
    this.armRig.rotation.x = -1.5 + Math.sin(this._introSway * 2.2) * 0.12;
    this.group.position.y = Math.abs(Math.sin(this._introSway * 1.4)) * 0.06;
    this.group.rotation.z = Math.sin(this._introSway * 1.1) * 0.02;
  }

  _chooseAttack(nd, players, force) {
    const r = Math.random();
    // Near: slam / pound / summon; far: charge / barrage / pound. Specials sprinkled
    // in. `force` (the overdue-wave trigger) overrides the roll with a guaranteed summon.
    if (force) this.attack = force;
    else if (nd < 8) this.attack = r < 0.34 ? 'slam' : (r < 0.6 ? 'pound' : (r < 0.8 ? 'summon' : 'barrage'));
    else            this.attack = r < 0.4 ? 'charge' : (r < 0.62 ? 'pound' : (r < 0.82 ? 'barrage' : 'summon'));
    this.state = 'telegraph';
    this.atkT = ATTACKS[this.attack].telegraph;
    this.ctx.audio?.growl?.();
    if (this.attack === 'summon') {
      // Reset the wave clock (shorter as he rages) so waves keep rolling whether the
      // summon came from the timer or the random roll.
      this._waveT = WAVE_INTERVAL * (0.55 + 0.45 * this.health / this.maxHealth);
      this._setupSummon(players);
    } else if (this.attack === 'barrage') this._setupBarrage(players);
  }

  // The local decal is a CHILD of the (rotated) boss group, so positions are LOCAL:
  // local -z is the boss's forward, matching where slam/charge/pound land.
  _animTelegraph() {
    const a = ATTACKS[this.attack];
    if (this.attack === 'summon' || this.attack === 'barrage') { this._pulseMarkers(1 - this.atkT / a.telegraph); return; }
    const k = 1 - this.atkT / a.telegraph; // 0 -> 1 over the windup
    this.tele.material.opacity = 0.3 + 0.4 * k + (k > 0.8 ? Math.abs(Math.sin(k * 50)) * 0.25 : 0);
    if (this.attack === 'charge') {
      const len = a.speed * a.active;
      this.tele.scale.set(a.hitR, len * 0.5, 1);
      this.tele.position.set(0, 0.05, -(len / 2 + 1));
    } else {
      const radius = a.radius * (0.45 + 0.55 * k);
      this.tele.scale.set(radius, radius, 1);
      this.tele.position.set(0, 0.05, this.attack === 'slam' ? -3.2 : 0); // slam zone ahead; pound under the boss
    }
  }

  _execute(players, nearest) {
    const a = ATTACKS[this.attack];
    this.state = 'attack'; this.atkT = a.active;
    this.tele.material.opacity = 0;
    if (this.attack === 'charge') {
      const t = nearest || nearestLiving(players, this.group.position).nearest;
      if (!t) { this.state = 'recover'; this.stateT = a.recover; return; }
      let dx = t.body.position.x - this.group.position.x, dz = t.body.position.z - this.group.position.z; const d = Math.hypot(dx, dz) || 1;
      this._charge = { x: dx / d, z: dz / d, hit: false };
      this.ctx.audio?.growl?.();
    } else if (this.attack === 'summon') {
      this._doSummon();
    } else if (this.attack === 'barrage') {
      // detonations distributed across the active window
      this._strikeStart = a.active;
      this._markers.slice(0, this._activeMarks).forEach((m, i) => { m.strikeT = (i / Math.max(1, this._activeMarks - 1)) * (a.active - 0.25); m.det = false; });
    } else { // slam / pound: a single AoE hit centred where the telegraph showed
      this._swing = 1;
      const fwd = this.attack === 'slam' ? 3.2 : 0, yaw = this.group.rotation.y;
      this._spawnShock(this.attack === 'pound' ? a.radius : a.radius * 0.85, fwd);
      this.ctx.audio?.monsterHit?.();
      const cx = this.group.position.x - Math.sin(yaw) * fwd;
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
    } else if (this.attack === 'barrage') {
      this._swing = Math.min(1, this._swing + dt * 3);
      const a = ATTACKS.barrage, elapsed = a.active - this.atkT;
      for (let i = 0; i < this._activeMarks; i++) {
        const m = this._markers[i];
        if (m.det || elapsed < m.strikeT) continue;
        m.det = true;
        this._burstMarker(m, a.radius); // this strike's own ring becomes its detonation flash
        this.ctx.audio?.monsterHit?.();
        for (const p of players) {
          if (p.downed) continue;
          if (Math.hypot(p.body.position.x - m.x, p.body.position.z - m.z) <= a.radius) this._hitPlayer(p, a.damage);
        }
      }
    } else if (this.attack !== 'summon') {
      this._swing = Math.min(1, this._swing + dt * 4); // slam/pound follow-through
    }
  }

  // ---- summon ----
  _setupSummon(players) {
    const a = ATTACKS.summon, { nearest } = nearestLiving(players, this.group.position);
    const tx = nearest ? nearest.body.position.x : this.group.position.x;
    const tz = nearest ? nearest.body.position.z : this.group.position.z;
    this._activeMarks = a.count;
    for (let i = 0; i < a.count; i++) {
      const ang = (i / a.count) * Math.PI * 2 + rand(-0.4, 0.4), rad = rand(3, 6);
      const m = this._markers[i];
      m.x = tx + Math.cos(ang) * rad; m.z = tz + Math.sin(ang) * rad; m.det = false; m._burst = 0;
      m.ring.material.color.setHex(0x55ff88); // green summon runes
      m.ring.position.set(m.x, 0.06, m.z); m.ring.scale.set(1.6, 1.6, 1); m.ring.visible = true; m.ring.material.opacity = 0;
    }
  }
  _doSummon() {
    this.ctx.audio?.sting?.();
    for (let i = 0; i < this._activeMarks; i++) {
      const m = this._markers[i];
      this.ctx.onSummon?.(m.x, m.z);  // main.js spawns an add (capped)
      this._burstMarker(m, 1.8);       // the rune flashes where the add appears (in place)
    }
    this._activeMarks = 0; // the used runes now play their burst, then auto-hide via _animMarkers
  }

  // ---- barrage ----
  _setupBarrage(players) {
    const a = ATTACKS.barrage, { nearest } = nearestLiving(players, this.group.position);
    const tx = nearest ? nearest.body.position.x : 30, tz = nearest ? nearest.body.position.z : 30;
    this._activeMarks = a.strikes;
    for (let i = 0; i < a.strikes; i++) {
      const m = this._markers[i];
      // cluster around the player + a couple of random arena spots
      m.x = tx + rand(-9, 9); m.z = tz + rand(-9, 9); m.det = false; m._burst = 0;
      m.ring.material.color.setHex(0xff3018); // red danger rings
      m.ring.position.set(m.x, 0.06, m.z); m.ring.visible = true; m.ring.material.opacity = 0;
      m.ring.scale.set(a.radius, a.radius, 1);
    }
  }

  _pulseMarkers(k) {
    for (let i = 0; i < this._activeMarks; i++) {
      const m = this._markers[i];
      m.ring.material.opacity = 0.25 + 0.45 * k + (k > 0.8 ? Math.abs(Math.sin(k * 40)) * 0.25 : 0);
    }
  }
  _hideMarkers() { for (const m of this._markers) { m.ring.visible = false; m.ring.material.opacity = 0; } this._activeMarks = 0; }

  // ---- shared fx ----
  _spawnShock(radius, fwd = 0) { this.shock.visible = true; this._shockT = 0.45; this._shockMax = radius; this.shock.position.set(0, 0.06, -fwd); }
  _animShock(dt) {
    if (!this.shock.visible) return;
    this._shockT -= dt;
    if (this._shockT <= 0) { this.shock.visible = false; this.shock.material.opacity = 0; return; }
    const k = 1 - this._shockT / 0.45;
    this.shock.scale.set(this._shockMax * k, this._shockMax * k, 1);
    this.shock.material.opacity = 0.7 * (1 - k);
  }
  // Turn a target's OWN ring into its detonation flash (in place) — no pool hijack.
  _burstMarker(m, radius) {
    this.ctx.effects?.spark?.(new THREE.Vector3(m.x, 0.4, m.z));
    m.ring.material.color.setHex(0xffd060); m.ring.position.set(m.x, 0.07, m.z);
    m.ring.visible = true; m.ring.material.opacity = 0.9; m._burst = 0.4; m._burstMax = radius * 1.4;
  }
  _animMarkers(dt) {
    for (const m of this._markers) {
      if (m._burst > 0) {
        m._burst -= dt;
        const k = 1 - m._burst / 0.4;
        m.ring.scale.set(m._burstMax * k, m._burstMax * k, 1);
        m.ring.material.opacity = 0.9 * (1 - k);
        if (m._burst <= 0) { m.ring.visible = false; m.ring.material.opacity = 0; }
      }
    }
  }

  _hitPlayer(p, dmg) {
    const dx = p.body.position.x - this.group.position.x, dz = p.body.position.z - this.group.position.z, d = Math.hypot(dx, dz) || 1;
    p.takeDamage(dmg, null, { x: dx / d, z: dz / d });
    this.ctx.effects.blood(p.body.position.clone().setY(1.1));
    this.ctx.onDamage?.({ amount: dmg, point: p.body.position.clone().setY(1.4), attacker: this, target: p });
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
    this._hideMarkers();                 // drop any pending summon/barrage rings
    this.tele.material.opacity = 0; this.shock.visible = false;
    // No synth death sound — main.js plays the boss_defeat.mp4 cinematic (his own
    // dying cry / crumble audio) and disposes the boss, then the win flow.
    this.ctx.onDefeated?.();
  }

  // Free the boss's GPU resources — called by main.js when the defeat video starts.
  // (The cached bark texture survives; it's a shared asset, not a per-mesh dispose.)
  disposeNow() {
    this.ctx.scene.remove(this.group); disposeGroup(this.group);
    this.ctx.scene.remove(this.fx); disposeGroup(this.fx);
  }
}
