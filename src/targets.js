// targets.js — simple training dummies to shoot at in Step 5 (before real
// monsters exist in Step 6). They flash white when hit, redden as they take
// damage, fall over at 0 HP, and respawn after a few seconds.
//
// They expose takeDamage(amount, point) + update(dt) — the SAME interface the
// monsters will use next step, so the weapon code won't change.
import * as THREE from 'three';

const RESPAWN_SECONDS = 3;

class TargetDummy {
  constructor(scene, position, hittables) {
    this.scene = scene;
    this.hittables = hittables;
    this.maxHealth = 100;
    this.health = this.maxHealth;
    this.dead = false;
    this._flash = 0;
    this._respawn = 0;

    this.group = new THREE.Group();
    const skin = () => new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.85 });

    this.bodyMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 0.9, 6, 12), skin());
    this.bodyMesh.position.y = 0.85;
    this.bodyMesh.userData.target = this;     // raycast hit -> this dummy
    this.group.add(this.bodyMesh);

    this.headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), skin());
    this.headMesh.position.y = 1.55;
    this.headMesh.userData.target = this;
    this.group.add(this.headMesh);

    this.group.position.copy(position);
    scene.add(this.group);
    this._hitMeshes = [this.bodyMesh, this.headMesh];
    hittables.push(...this._hitMeshes);

    this._refreshColor();
  }

  _refreshColor() {
    const frac = Math.max(0, this.health / this.maxHealth);
    const col = new THREE.Color(0xffffff).lerp(new THREE.Color(0xc23b3b), 1 - frac);
    this.bodyMesh.material.color.copy(col);
    this.headMesh.material.color.copy(col);
  }

  _setEmissive(hex) {
    this.bodyMesh.material.emissive.setHex(hex);
    this.headMesh.material.emissive.setHex(hex);
  }

  takeDamage(amount) {
    if (this.dead) return;
    this.health -= amount;
    this._flash = 0.08;
    this._setEmissive(0xffffff); // bright flash on hit
    if (this.health <= 0) {
      this.health = 0;
      this._die();
    } else {
      this._refreshColor();
    }
  }

  _removeFromHittables() {
    for (const m of this._hitMeshes) {
      const i = this.hittables.indexOf(m);
      if (i >= 0) this.hittables.splice(i, 1);
    }
  }

  _die() {
    this.dead = true;
    this.group.visible = false;
    this.group.rotation.z = Math.PI / 2; // tip over (seen briefly before hidden)
    this._respawn = RESPAWN_SECONDS;
    this._removeFromHittables();
  }

  _respawnNow() {
    this.dead = false;
    this.health = this.maxHealth;
    this.group.rotation.z = 0;
    this.group.visible = true;
    this._setEmissive(0x000000);
    this._refreshColor();
    this.hittables.push(...this._hitMeshes);
  }

  update(dt) {
    if (this._flash > 0) {
      this._flash -= dt;
      if (this._flash <= 0 && !this.dead) this._setEmissive(0x000000);
    }
    if (this.dead) {
      this._respawn -= dt;
      if (this._respawn <= 0) this._respawnNow();
    }
  }
}

export function createTrainingTargets(scene, hittables) {
  const spots = [
    new THREE.Vector3(-5, 0, -4),
    new THREE.Vector3(0, 0, -5),
    new THREE.Vector3(5, 0, -4),
  ];
  return spots.map((p) => new TargetDummy(scene, p, hittables));
}
