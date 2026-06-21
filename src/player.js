// player.js — the first-person controller. Owns a camera (the player's eyes),
// a visible character + held weapon + nametag (so teammates see them), a weapon
// controller, health (friendly fire), movement sounds, and a cheap procedural
// walk animation.
import * as THREE from 'three';
import { buildCharacter, makeNametag, buildWeaponModel, makeReviveRing } from './characters.js';
import { WeaponController } from './weapons.js';

const EYE_HEIGHT = 1.7;
const RADIUS     = 0.4;
const MOVE_SPEED = 5;
const SPRINT_MULTIPLIER = 1.8;
const GRAVITY    = 20;
const JUMP_SPEED = 7;
const MAX_JUMPS  = 2;
const MAX_PITCH  = Math.PI / 2 - 0.05;
const PLAYER_KNOCK = 2.2; // knockback impulse when shot/hit (metres/sec)
const GUN_ARM_PITCH = 1.5; // right-arm forward pose so the held gun points ahead (~horizontal)
const BASE_FOV = 75;       // normal field of view (matches the camera)
const AIM_FOV  = 52;       // zoomed-in field of view while aiming down sights
const FLASH_INTENSITY = 8; // flashlight brightness when on (tuned for dark stages)

export class Player {
  constructor(level, options = {}) {
    this.level = level; // provides collide(x,z,r) + ceilingY
    const position = options.position ?? { x: 0, z: 0 };
    this.color = options.color ?? 0xffffff;
    this.name = options.name ?? 'Player';
    this.preset = options.preset ?? 'survivor';
    this.variant = options.variant ?? 'male';
    this.audio = options.audio ?? null;

    this.maxHealth = 100;
    this.health = this.maxHealth;
    this._hitFlash = 0;
    this.hurtFlash = 0; // 0..1, drives the red "hurt" vignette in this player's own view
    this._knockVel = { x: 0, z: 0 }; // decaying knockback velocity when hit
    this._shake = 0;    // 0..1, camera shake when hit

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(position.x, EYE_HEIGHT, position.z);

    this.yaw = 0;
    this.pitch = 0;
    this.velocityY = 0;
    this.onGround = true;
    this.jumpsUsed = 0;
    this._jumpPrev = false;
    this._stepTimer = 0;
    this._walkPhase = 0;
    this.demoController = null; // set for no-controller slots (scripted bot)
    this.aiming = false;        // true while the aim button is held (ADS)

    this.weapons = new WeaponController(['pistol', 'rifle'], options.weapon); // chosen weapon starts equipped

    // --- Visible character (+ swingable parts for the walk animation) ---
    this.body = new THREE.Group();
    this.character = buildCharacter({ preset: this.preset, variant: this.variant, color: this.color });
    this._parts = this.character.userData.parts;
    this.body.add(this.character);

    // --- Held weapon models (one per weapon; we show the equipped one). They
    //     mount on the RIGHT HAND anchor so they look genuinely held and follow
    //     the arm. Rotated so the (-Z) barrel runs along the arm → points ahead. ---
    this.weaponModels = {
      pistol: buildWeaponModel('pistol'),
      rifle: buildWeaponModel('rifle'),
    };
    const rHand = this.character.userData.parts.rHand;
    for (const key of Object.keys(this.weaponModels)) {
      const m = this.weaponModels[key];
      m.rotation.set(-Math.PI / 2, 0, 0); // align barrel with the arm direction
      m.position.set(0.0, -0.04, 0.0);    // nestle into the hand
      rHand.add(m);
    }

    // --- First-person view model: the gun YOU see in your OWN view. It floats
    //     in front of the camera; split-screen shows it only in this player's
    //     own viewport. ---
    this.viewModel = new THREE.Group();
    this.viewModelWeapons = {
      pistol: buildWeaponModel('pistol', { arms: true, armColor: this.color }),
      rifle: buildWeaponModel('rifle', { arms: true, armColor: this.color }),
    };
    for (const key of Object.keys(this.viewModelWeapons)) {
      this.viewModelWeapons[key].scale.setScalar(1.3);
      this.viewModel.add(this.viewModelWeapons[key]);
    }
    this.viewModel.visible = false;
    this._vmOffset = new THREE.Vector3(0.13, -0.09, -0.55);

    // --- Floating nametag ---
    this.nametag = makeNametag(this.name, this.color);
    this.nametag.position.set(0, 2.05, 0);
    this.body.add(this.nametag);

    // --- Downed state + radial revive ring (a beacon teammates see) ---
    this.downed = false;
    this.reviveProgress = 0;
    this.isReviving = false; // true while THIS player is reviving someone (rooted in place)
    this.spawnPos = { x: position.x, z: position.z };
    const ring = makeReviveRing();
    this.reviveRing = ring.sprite;
    this._drawRing = ring.draw;
    this._lastRingProgress = -1;
    this.reviveRing.position.set(0, 2.3, 0);
    this.reviveRing.visible = false;
    this.body.add(this.reviveRing);

    // --- Solid invisible hitbox so shots reliably hit this player (the visible
    //     character is thin boxes with gaps; a capsule fills the silhouette).
    //     opacity:0 renders nothing but still takes part in raycasts. ---
    this.hitbox = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.42, 1.0, 4, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    this.hitbox.position.y = 0.9;
    this.hitbox.userData.target = this;
    this.body.add(this.hitbox);
    this.hitMeshes = [this.hitbox];

    this.body.position.set(position.x, 0, position.z);

    // --- Flashlight: a spotlight that rides with the eyes. No shadows (we may
    //     have 3 of these on screen). main.js adds it + its target to the scene;
    //     it's aimed each frame in update()/_updateDowned() via _aimFlashlight(). ---
    this.flashOn = true;
    this._flashPrev = false;
    this.flashlight = new THREE.SpotLight(0xfff2d0, FLASH_INTENSITY, 24, 0.5, 0.4, 1.0);
    this.flashlight.castShadow = false;
    this.flashTarget = new THREE.Object3D();
    this.flashlight.target = this.flashTarget;

    this._forward = new THREE.Vector3();
    this._right   = new THREE.Vector3();
    this._move    = new THREE.Vector3();
    this._tmpVec  = new THREE.Vector3();
  }

  setBodyVisible(v) { this.body.visible = v; }
  setViewModelVisible(v) { this.viewModel.visible = v; }

  // Toggle on a fresh press, then park the spotlight at the eyes aimed forward.
  _aimFlashlight(input) {
    if (input.flashlight && !this._flashPrev) { this.flashOn = !this.flashOn; this.audio?.flashlightClick?.(); }
    this._flashPrev = !!input.flashlight;
    this.flashlight.position.copy(this.camera.position);
    this.flashTarget.position.copy(this.camera.position)
      .add(this._tmpVec.set(0, 0, -1).applyQuaternion(this.camera.quaternion).multiplyScalar(8));
    this.flashlight.intensity = this.flashOn ? FLASH_INTENSITY : 0;
  }

  // World position of the equipped weapon's muzzle (so tracers start at the gun).
  // Uses the first-person view model, which sits just in front of the camera.
  getMuzzleWorld(target) {
    const model = this.viewModelWeapons[this.weapons.currentKey];
    const muzzle = model && model.userData.muzzle;
    return muzzle ? muzzle.getWorldPosition(target) : this.camera.getWorldPosition(target);
  }

  takeDamage(amount, point, dir) {
    if (this.downed) return;
    this.health = Math.max(0, this.health - amount);
    if (this.health > 0) this.audio?.hurt?.(); // non-fatal hit (the downing hit gets the "down" sound)
    this._hitFlash = 0.12;
    this.hurtFlash = 1;
    this._shake = 1;
    if (dir) { // shove away from whatever hit us
      const hl = Math.hypot(dir.x, dir.z) || 1;
      this._knockVel.x += (dir.x / hl) * PLAYER_KNOCK;
      this._knockVel.z += (dir.z / hl) * PLAYER_KNOCK;
    }
    if (this.health <= 0) this._enterDowned();
  }

  _enterDowned() {
    this.downed = true;
    this.reviveProgress = 0;
    this.velocityY = 0;
    this.onGround = true;
    this.reviveRing.visible = true;
    this._drawRing(0);
    this._lastRingProgress = 0;
    this.audio?.downed?.();
  }

  // Called by the revive system once a teammate finishes reviving.
  revive() {
    this.downed = false;
    this.reviveProgress = 0;
    this.health = 50;
    this.reviveRing.visible = false;
    this.character.rotation.x = 0;
    this.character.position.y = 0;
    this.camera.position.y = EYE_HEIGHT;
    this._clearEmissive();
    this.audio?.revive?.();
  }

  heal(amount) {
    if (this.downed) return;
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  // Full reset for restarting a stage.
  reset() {
    this.downed = false;
    this.reviveProgress = 0;
    this.health = this.maxHealth;
    this.weapons.resetAmmo(); // fresh mags + reserves each stage (so you never enter dry)
    this.hurtFlash = 0;
    this._shake = 0;
    this._knockVel.x = 0; this._knockVel.z = 0;
    this.velocityY = 0;
    this.onGround = true;
    this.yaw = 0; this.pitch = 0;
    this.camera.position.set(this.spawnPos.x, EYE_HEIGHT, this.spawnPos.z);
    this.camera.rotation.set(0, 0, 0);
    this.character.rotation.x = 0;
    this.character.position.y = 0;
    this.reviveRing.visible = false;
    this._clearEmissive();
    this.body.position.set(this.spawnPos.x, 0, this.spawnPos.z);
  }

  _clearEmissive() {
    this.character.traverse((o) => { if (o.material && o.material.emissive) o.material.emissive.setHex(0x000000); });
  }

  update(dt, input) {
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5); // fade hurt vignette

    // Aim down sights: hold to zoom the view in; weapons.js tightens accuracy.
    // Lerped both ways so it eases in/out. (split-screen applies fov each frame.)
    this.aiming = !!input.aim && !this.downed && !this.isReviving;
    const targetFov = this.aiming ? AIM_FOV : BASE_FOV;
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 0.18);

    if (this.downed) { this._updateDowned(dt, input); return; }

    // --- Look ---
    this.yaw   -= input.look.x;
    this.pitch -= input.look.y;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -MAX_PITCH, MAX_PITCH);
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    // --- Facing directions, flattened to the floor ---
    this.camera.getWorldDirection(this._forward);
    this._forward.y = 0;
    this._forward.normalize();
    this._right.crossVectors(this._forward, this.camera.up).normalize();

    // --- Movement (rooted in place while reviving a teammate) ---
    this._move.set(0, 0, 0);
    if (!this.isReviving) {
      this._move.addScaledVector(this._forward, input.move.y);
      this._move.addScaledVector(this._right, input.move.x);
      const mag = this._move.length();
      if (mag > 1) this._move.divideScalar(mag);
      const speed = MOVE_SPEED * (input.sprint ? SPRINT_MULTIPLIER : 1);
      this._move.multiplyScalar(speed * dt);
    }

    const pos = this.camera.position;
    pos.x += this._move.x;
    pos.z += this._move.z;

    // Knockback from being hit (applies even while rooted-reviving).
    pos.x += this._knockVel.x * dt;
    pos.z += this._knockVel.z * dt;
    const kd = Math.max(0, 1 - dt * 10);
    this._knockVel.x *= kd; this._knockVel.z *= kd;

    // --- Jump (double), on a fresh press ---
    const jumpPressed = input.jump && !this._jumpPrev && !this.isReviving;
    if (jumpPressed && this.jumpsUsed < MAX_JUMPS) {
      this.velocityY = JUMP_SPEED;
      this.jumpsUsed++;
      this.onGround = false;
      this.audio?.jump();
    }
    this._jumpPrev = input.jump;

    // --- Gravity + ground/prop-top support (with landing sound) ---
    const wasOnGround = this.onGround;
    this.velocityY -= GRAVITY * dt;
    pos.y += this.velocityY * dt;
    // The ground is the floor, OR the top of a solid prop the player is standing
    // on / dropping onto (only catch it when not rising, so jumps arc cleanly).
    let groundY = EYE_HEIGHT;
    if (this.velocityY <= 0) groundY = EYE_HEIGHT + this.level.groundHeightAt(pos.x, pos.z, RADIUS, pos.y - EYE_HEIGHT);
    if (pos.y <= groundY) {
      pos.y = groundY;
      this.velocityY = 0;
      this.onGround = true;
      this.jumpsUsed = 0;
    } else {
      this.onGround = false;
    }
    // Don't poke through the (low) ceiling on a double jump.
    const ceil = this.level.ceilingY - 0.2;
    if (pos.y > ceil) { pos.y = ceil; if (this.velocityY > 0) this.velocityY = 0; }
    if (!wasOnGround && this.onGround) this.audio?.land();

    // --- Wall + solid-prop collision (feet height decides what blocks vs holds you up) ---
    const c = this.level.collide(pos.x, pos.z, RADIUS, pos.y - EYE_HEIGHT);
    pos.x = c.x; pos.z = c.z;

    // --- Footstep sounds ---
    const moving = !this.isReviving && (input.move.x !== 0 || input.move.y !== 0);
    if (this.onGround && moving) {
      this._stepTimer -= dt;
      if (this._stepTimer <= 0) {
        if (this.level.water) this.audio?.waterStep?.(); // ankle-deep pool water → wet splash
        else this.audio?.footstep(!!input.sprint);
        this._stepTimer = input.sprint ? 0.30 : 0.45;
      }
    } else {
      this._stepTimer = 0;
    }

    // --- Body follows camera (incl. jump height) ---
    this.body.position.set(pos.x, pos.y - EYE_HEIGHT, pos.z);
    this.body.rotation.y = this.yaw;

    // --- Show the equipped weapon model (third-person, on the body) ---
    const eq = this.weapons.currentKey;
    this.weaponModels.pistol.visible = (eq === 'pistol');
    this.weaponModels.rifle.visible = (eq === 'rifle');

    // --- Position the first-person view-model gun just in front of the camera ---
    this._tmpVec.copy(this._vmOffset).applyQuaternion(this.camera.quaternion);
    this.viewModel.position.copy(this.camera.position).add(this._tmpVec);
    this.viewModel.quaternion.copy(this.camera.quaternion);
    this.viewModelWeapons.pistol.visible = (eq === 'pistol');
    this.viewModelWeapons.rifle.visible = (eq === 'rifle');

    // --- Cheap procedural walk: swing legs/arms + bob while moving ---
    this._animateWalk(dt, moving && this.onGround, !!input.sprint);

    // --- Brief red flash when hit ---
    if (this._hitFlash > 0) {
      this._hitFlash -= dt;
      const hex = this._hitFlash > 0 ? 0x661111 : 0x000000;
      this.character.traverse((o) => {
        if (o.material && o.material.emissive) o.material.emissive.setHex(hex);
      });
    }

    // Camera shake when hit (visual only — applied after aim/movement).
    if (this._shake > 0) {
      this.camera.rotation.x += (Math.random() - 0.5) * 0.05 * this._shake;
      this.camera.rotation.y += (Math.random() - 0.5) * 0.05 * this._shake;
      this._shake = Math.max(0, this._shake - dt * 4);
    }

    this._aimFlashlight(input);
  }

  _animateWalk(dt, walking, running) {
    const amp = walking ? (running ? 0.7 : 0.5) : 0;
    if (walking) this._walkPhase += (running ? 12 : 8) * dt;
    const s = Math.sin(this._walkPhase) * amp;
    const p = this._parts;
    if (p) {
      // legs swing opposite; the LEFT arm swings, the RIGHT arm holds the gun
      // forward (steady aim, with only a tiny sway so it still feels alive).
      p.lLeg.rotation.x = THREE.MathUtils.lerp(p.lLeg.rotation.x, s, 0.25);
      p.rLeg.rotation.x = THREE.MathUtils.lerp(p.rLeg.rotation.x, -s, 0.25);
      p.lArm.rotation.x = THREE.MathUtils.lerp(p.lArm.rotation.x, -s * 0.7, 0.25);
      p.rArm.rotation.x = THREE.MathUtils.lerp(p.rArm.rotation.x, GUN_ARM_PITCH + s * 0.06, 0.2);
    }
    const bobTarget = walking ? Math.abs(Math.sin(this._walkPhase)) * 0.05 : 0;
    this.character.position.y = THREE.MathUtils.lerp(this.character.position.y, bobTarget, 0.25);
  }

  // Downed: collapsed on the floor. Can still look around, but can't act. The
  // character glows red->green as a teammate revives it.
  _updateDowned(dt, input) {
    this.yaw -= input.look.x;
    this.pitch = THREE.MathUtils.clamp(this.pitch - input.look.y, -MAX_PITCH, MAX_PITCH);
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    const pos = this.camera.position;
    pos.y += (0.5 - pos.y) * Math.min(1, dt * 6); // sink to the floor

    this.body.position.set(pos.x, 0, pos.z);
    this.body.rotation.y = this.yaw;
    this.character.rotation.x = -Math.PI / 2;     // collapsed
    this.character.position.y = 0.25;

    // Dim red glow on the collapsed body.
    this.character.traverse((o) => { if (o.material && o.material.emissive) o.material.emissive.setHex(0x330808); });

    // Radial revive ring (redraw only when progress changes).
    this.reviveRing.visible = true;
    if (Math.abs(this.reviveProgress - this._lastRingProgress) > 0.01 || this.reviveProgress >= 1) {
      this._drawRing(this.reviveProgress);
      this._lastRingProgress = this.reviveProgress;
    }

    this._aimFlashlight(input); // beam still follows where a downed player looks
  }
}
