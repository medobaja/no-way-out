// objectives.js — the per-stage challenge that gates the exit. Each stage can use
// a different kind of objective so the game doesn't feel like "collect items" four
// times. Completing the objective unlocks the exit. Each type provides hint text
// for the on-screen prompt. Types:
//   keycard  — find one keycard
//   fuses    — collect N fuses scattered in the maze
//   switches — pull N numbered levers in the right order (1 -> N)
//   reach    — get to a glowing beacon somewhere in the maze
//   survive  — stay alive through a timed wave
//   repair   — hold E by a generator until it's powered up
import * as THREE from 'three';

const PICKUP_RANGE = 1.7;
const DONE_HINT = 'Exit unlocked — escape!';

// ---------- shared little props ----------
function makeKeycard() {
  return new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.48, 0.05),
    new THREE.MeshStandardMaterial({ color: 0xffd24d, emissive: 0xb88a10, emissiveIntensity: 1.2, roughness: 0.4 })
  );
}
function makeFuse() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 0.42, 10),
    new THREE.MeshStandardMaterial({ color: 0x66ccff, emissive: 0x1a6aa0, emissiveIntensity: 1.1, roughness: 0.4 })
  );
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.06, 10),
    new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.6 })
  );
  cap.position.y = 0.24;
  g.add(body, cap);
  return g;
}

// A flat number badge that floats above a lever so players know the order.
function makeNumberSprite(num) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(0,0,0,0.65)';
  x.beginPath(); x.arc(32, 32, 28, 0, Math.PI * 2); x.fill();
  x.lineWidth = 4; x.strokeStyle = '#ffe27a'; x.stroke();
  x.fillStyle = '#ffe27a';
  x.font = 'bold 42px system-ui, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(num), 32, 35);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(0.34, 0.34, 1);
  return s;
}

function makeLever(num) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.7, 0.26),
    new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.75, metalness: 0.3 })
  );
  base.position.y = 0.35; g.add(base);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0xaa1010, emissiveIntensity: 1.4 });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), lampMat);
  lamp.position.set(0, 0.62, -0.14); g.add(lamp);
  const arm = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.035, 0.24, 4, 6),
    new THREE.MeshStandardMaterial({ color: 0xb0b0b0, roughness: 0.45, metalness: 0.6 })
  );
  arm.position.set(0, 0.55, -0.05); arm.rotation.x = -0.7; g.add(arm);
  const label = makeNumberSprite(num);
  label.position.set(0, 0.95, 0); g.add(label);
  g.userData = { lampMat, arm };
  return g;
}

function makeBeacon() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.42, 0.2, 12),
    new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.6 })
  );
  base.position.y = 0.1; g.add(base);
  // a tall additive WHITE "light column" so it reads from across the maze (and in the dark)
  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.13, 3.0, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
  column.position.y = 1.7; g.add(column);
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 14, 12),
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.6 })
  );
  core.position.y = 0.55; g.add(core);
  const light = new THREE.PointLight(0xffffff, 1.4, 7);
  light.position.y = 1.0; g.add(light);
  g.userData = { core };
  return g;
}

function makeGenerator() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 0.85, 0.55),
    new THREE.MeshStandardMaterial({ color: 0x2e2e34, roughness: 0.7, metalness: 0.45 })
  );
  body.position.y = 0.45; g.add(body);
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x66ff88, emissive: 0x33cc55, emissiveIntensity: 0.4 });
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.58, 12), coreMat);
  core.position.set(0, 0.55, -0.29); core.rotation.x = Math.PI / 2; g.add(core);
  // a couple of pipes for a "machine" read
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x555560, roughness: 0.5, metalness: 0.6 });
  for (const dx of [-0.28, 0.28]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.85, 8), pipeMat);
    pipe.position.set(dx, 0.45, 0.2); g.add(pipe);
  }
  const light = new THREE.PointLight(0x66ff88, 0.6, 5);
  light.position.set(0, 0.8, 0); g.add(light);
  g.userData = { core, light };
  return g;
}

// ---------- collectibles (keycard / fuses) ----------
class Collectible {
  constructor(scene, mesh, position) {
    this.scene = scene;
    this.mesh = mesh;
    this.collected = false;
    this._bob = Math.random() * Math.PI * 2;
    mesh.position.set(position.x, 1.0, position.z);
    scene.add(mesh);
  }
  update(dt, players) {
    if (this.collected) return false;
    this._bob += dt * 2;
    this.mesh.position.y = 1.0 + Math.sin(this._bob) * 0.12;
    this.mesh.rotation.y += dt * 1.5;
    for (const p of players) {
      if (p.downed) continue;
      const d = Math.hypot(p.body.position.x - this.mesh.position.x, p.body.position.z - this.mesh.position.z);
      if (d < PICKUP_RANGE) {
        this.collected = true;
        this.scene.remove(this.mesh);
        return true; // newly collected this frame
      }
    }
    return false;
  }
  dispose() { if (!this.collected) this.scene.remove(this.mesh); }
}

function collectObjective(ctx, items, hint) {
  const { audio } = ctx;
  const total = items.length;
  let collected = 0;
  return {
    update(dt, players) {
      for (const it of items) if (it.update(dt, players)) { collected++; audio?.pickup?.(); }
    },
    get complete() { return collected >= total; },
    hintText() { return collected >= total ? DONE_HINT : hint(collected, total); },
    dispose() { for (const it of items) it.dispose(); },
  };
}

// ---------- switches: pull numbered levers in order ----------
function switchesObjective(def, ctx) {
  const { level, scene, audio } = ctx;
  const total = def.switches || 3;
  const levers = [];
  for (let i = 0; i < total; i++) {
    const group = makeLever(i + 1);
    const p = level.randomFloorPoint();
    group.position.set(p.x, 0, p.z);
    scene.add(group);
    levers.push({ group, on: false, x: p.x, z: p.z });
  }
  let next = 0;              // index of the next lever expected (0-based)
  const prevPress = [];      // per-player edge detection
  function setLever(lv, on) {
    lv.on = on;
    const m = lv.group.userData.lampMat;
    m.color.setHex(on ? 0x30ff30 : 0xff3030);
    m.emissive.setHex(on ? 0x10aa10 : 0xaa1010);
    lv.group.userData.arm.rotation.x = on ? 0.7 : -0.7;
  }
  return {
    update(dt, players, inputs) {
      for (let i = 0; i < players.length; i++) {
        const pl = players[i];
        if (pl.downed) continue;
        const pressing = !!(inputs && inputs[i] && inputs[i].interact);
        const fresh = pressing && !prevPress[i];
        prevPress[i] = pressing;
        if (!fresh) continue;
        for (let k = 0; k < levers.length; k++) {
          const lv = levers[k];
          if (lv.on) continue;
          if (Math.hypot(pl.body.position.x - lv.x, pl.body.position.z - lv.z) > 2.0) continue;
          if (k === next) {            // correct box in the sequence
            setLever(lv, true);
            audio?.box?.(next + 1);    // box1 / box2 / box3 for the 1st / 2nd / 3rd box
            next++;
          } else {                     // wrong order — reset the whole sequence
            for (const r of levers) setLever(r, false);
            next = 0;
            audio?.button2?.();
          }
          break;
        }
      }
    },
    // Show an interact prompt when standing by an un-activated box.
    nearPrompt(x, z) {
      for (const lv of levers) {
        if (!lv.on && Math.hypot(x - lv.x, z - lv.z) <= 2.0) return 'Press ○ — box';
      }
      return null;
    },
    get complete() { return next >= total; },
    hintText() {
      return next >= total ? DONE_HINT : `Pull the boxes in order (1 → ${total})   ${next}/${total}`;
    },
    dispose() { for (const lv of levers) scene.remove(lv.group); },
  };
}

// ---------- reach: get to the beacon ----------
function reachObjective(def, ctx) {
  const { level, scene } = ctx;
  const p = level.randomFloorPoint();
  const beacon = makeBeacon();
  beacon.position.set(p.x, 0, p.z);
  scene.add(beacon);
  let done = false, t = 0;
  return {
    update(dt, players) {
      t += dt;
      beacon.userData.core.material.emissiveIntensity = 2.2 + Math.sin(t * 4) * 0.8; // gentle pulse
      if (done) return;
      for (const pl of players) {
        if (pl.downed) continue;
        if (Math.hypot(pl.body.position.x - p.x, pl.body.position.z - p.z) < 2.2) { done = true; break; }
      }
    },
    get complete() { return done; },
    hintText() { return done ? DONE_HINT : 'Reach the glowing white beacon'; },
    dispose() { scene.remove(beacon); },
  };
}

// How long the climax survival stage lasts, in seconds. Single knob to tune.
export const SURVIVE_SECONDS = 120;

// ---------- survive: hold out for SURVIVE_SECONDS against escalating waves ----------
function surviveObjective(def, ctx) {
  const total = def.surviveTime || SURVIVE_SECONDS;
  let t = total;
  const { monsters } = ctx;
  return {
    kind: 'survive',
    get timeLeft() { return t; },
    get total() { return total; },
    update(dt) {
      t = Math.max(0, t - dt);
      // A real survival gauntlet: a big swarm that ramps as the clock drops — cap
      // 14 -> 18 active, refills speeding up from every 1.2s to 0.6s, so as monsters
      // die new ones keep streaming in. Now that they actually path to you (flow
      // field), 18 is a constant siege; the cap + fog keep it smooth on split-screen.
      if (monsters) {
        const k = 1 - t / total; // 0 at the start, 1 at the end
        monsters.maxActive = Math.round(14 + k * 4);
        monsters.spawnInterval = Math.max(0.6, 1.2 - k * 0.6);
        monsters.surge = true; // mixed all-types climax spawn mix
      }
    },
    get complete() { return t <= 0; },
    hintText() { return t <= 0 ? DONE_HINT : 'SURVIVE — outlast the swarm'; },
    dispose() { if (monsters) monsters.surge = false; },
  };
}

// ---------- repair: hold E by the generator to power it ----------
function repairObjective(def, ctx) {
  const { level, scene, audio } = ctx;
  const p = level.randomFloorPoint();
  const gen = makeGenerator();
  gen.position.set(p.x, 0, p.z);
  scene.add(gen);
  const time = def.repairTime || 6;
  let prog = 0, sparkT = 0;
  return {
    update(dt, players, inputs) {
      let repairing = false;
      for (let i = 0; i < players.length; i++) {
        const pl = players[i];
        if (pl.downed) continue;
        const near = Math.hypot(pl.body.position.x - p.x, pl.body.position.z - p.z) < 2.5;
        if (near && inputs && inputs[i] && inputs[i].interact) { repairing = true; break; }
      }
      if (repairing && prog < 1) {
        prog = Math.min(1, prog + dt / time);
        sparkT -= dt;
        if (sparkT <= 0) { audio?.button1?.(); sparkT = 0.4; } // working "clunk" while held
      }
      const lit = 0.4 + prog * 2.6;
      gen.userData.core.material.emissiveIntensity = lit;
      gen.userData.light.intensity = 0.6 + prog * 1.6;
    },
    get complete() { return prog >= 1; },
    hintText() { return prog >= 1 ? DONE_HINT : `Power the generator — hold E   ${Math.round(prog * 100)}%`; },
    dispose() { scene.remove(gen); },
  };
}

// def = { objective: 'keycard'|'fuses'|'switches'|'reach'|'survive'|'repair'|'none', ... }
export function createObjective(def, ctx) {
  const type = def.objective || 'none';
  switch (type) {
    case 'keycard':
      return collectObjective(ctx, [new Collectible(ctx.scene, makeKeycard(), ctx.level.randomFloorPoint())],
        () => 'Find the keycard to unlock the exit');
    case 'fuses': {
      const n = def.fuses || 3;
      const items = [];
      for (let i = 0; i < n; i++) items.push(new Collectible(ctx.scene, makeFuse(), ctx.level.randomFloorPoint()));
      return collectObjective(ctx, items, (c, t) => `Collect the fuses to unlock the exit   ${c}/${t}`);
    }
    case 'switches': return switchesObjective(def, ctx);
    case 'reach':    return reachObjective(def, ctx);
    case 'survive':  return surviveObjective(def, ctx);
    case 'repair':   return repairObjective(def, ctx);
    default:
      return {
        update() {},
        get complete() { return true; },
        hintText() { return 'Reach the exit'; },
        dispose() {},
      };
  }
}
