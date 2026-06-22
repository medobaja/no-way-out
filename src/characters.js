// characters.js — the character preset system (detective/soldier/medic/survivor,
// male/female, recolored by the player's colour), a held weapon model, and the
// floating nametag. Limbs hang from hip/shoulder PIVOT groups so they can be
// swung for a simple walk animation (see player.js).
//
// All placeholders — swappable for real rigged models later.
import * as THREE from 'three';
import { getMaxAnisotropy } from './level.js';
import { bakeByMaterial } from './monsterutil.js';

// Quilted hazmat-suit fabric photo, shared by every character (cached + reused like
// the level's wall photos: sRGB, RepeatWrapping, mipmaps, max anisotropy). It is the
// suit material's `map`, so the final colour = fabric × the player's chosen colour
// (MeshStandardMaterial multiplies them) — the quilting detail shows while each
// player keeps their own suit colour.
let _hazmatTex = null;
function hazmatSuitTexture() {
  if (_hazmatTex) return _hazmatTex;
  const t = new THREE.TextureLoader().load('/textures/hazmat.jpg');
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 1.5);                 // quilt reads at a natural panel scale on the suit
  t.anisotropy = getMaxAnisotropy();
  t.generateMipmaps = true;
  _hazmatTex = t;
  return t;
}

export const CHARACTER_PRESETS = [
  { key: 'detective', name: 'Detective', blurb: 'Calm, observant' },
  { key: 'soldier',   name: 'Soldier',   blurb: 'Tough, front-line' },
  { key: 'medic',     name: 'Medic',     blurb: 'Support, healing' },
  { key: 'survivor',  name: 'Survivor',  blurb: 'Scrappy underdog' },
];

function mat(color, roughness = 0.75) {
  return new THREE.MeshStandardMaterial({ color, roughness });
}
function darken(hex, factor) {
  return new THREE.Color(hex).multiplyScalar(factor).getHex();
}
const bx = (w, h, d, material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);

// A suit LEG hanging from a hip pivot (rotating the pivot swings it for the walk
// animation): tapered thigh+shin in suit fabric, a knee pad, and a rubber boot that
// juts FORWARD (-Z, the way the figure faces). All baked to ~1 mesh/material so the
// detail is cheap; the pivot still swings the baked geometry.
function suitLeg(pivotX, legH, suitMat, bootMat) {
  const pivot = new THREE.Group(); pivot.position.set(pivotX, legH, 0);
  const c = new THREE.Group();
  const thighLen = legH * 0.6, shinLen = legH * 0.3;
  const thigh = bx(0.205, thighLen, 0.23, suitMat); thigh.position.y = -thighLen / 2; c.add(thigh);
  const shin = bx(0.17, shinLen, 0.2, suitMat); shin.position.y = -thighLen - shinLen / 2; c.add(shin);
  const knee = bx(0.185, 0.07, 0.215, bootMat); knee.position.y = -thighLen; c.add(knee);
  const ankleY = -legH + 0.07;
  const boot = bx(0.19, 0.13, 0.24, bootMat); boot.position.set(0, ankleY, -0.01); c.add(boot);
  const toe = bx(0.19, 0.09, 0.18, bootMat); toe.position.set(0, ankleY - 0.02, -0.17); c.add(toe); // foot points forward
  pivot.add(bakeByMaterial(c));
  return pivot;
}

// A suit ARM from a shoulder pivot: a padded shoulder, a tapered sleeve, and a
// gloved hand at the tip (cuff + glove). Baked like the leg.
function suitArm(pivotX, pivotY, armH, suitMat, gloveMat) {
  const pivot = new THREE.Group(); pivot.position.set(pivotX, pivotY, 0);
  const c = new THREE.Group();
  const pad = bx(0.165, 0.13, 0.185, gloveMat); pad.position.y = -0.03; c.add(pad);
  const upper = armH * 0.86;
  const sleeve = bx(0.135, upper, 0.155, suitMat); sleeve.position.y = -0.08 - upper / 2; c.add(sleeve);
  const cuff = bx(0.15, 0.05, 0.17, gloveMat); cuff.position.y = -armH + 0.07; c.add(cuff);
  const glove = bx(0.145, 0.14, 0.165, gloveMat); glove.position.y = -armH + 0.0; c.add(glove);
  pivot.add(bakeByMaterial(c));
  return pivot;
}

// Build a HAZMAT EXPLORER standing on the floor (feet at y=0), facing -Z, ~1.8m
// tall: a tapered fabric suit (hazmat photo × the player's colour), a hooded
// gas-mask head with a glossy panoramic VISOR + respirator filter and breathing
// hose, rubber gloves + forward boots, and a twin air-tank backpack. Built detailed
// then BAKED to ~1 mesh per material (cheap across split-screen views); only the 4
// limb pivots + the weapon hand stay live. Animatable parts in userData.parts.
export function buildCharacter({ preset = 'survivor', variant = 'male', color = 0xffffff } = {}) {
  const g = new THREE.Group();
  const female = variant === 'female';
  const shoulder = female ? 0.42 : 0.50;
  const hip = female ? 0.30 : 0.34;
  const legH = 0.82, torsoH = 0.62, armH = 0.60;
  const torsoTop = legH + torsoH; // ~1.44
  const headY = torsoTop + 0.22;  // ~1.66

  // Shared materials (a handful per character, reused across its baked meshes).
  const suitMat = new THREE.MeshStandardMaterial({ color, roughness: 0.72, map: hazmatSuitTexture() }); // fabric × colour
  const rubber  = new THREE.MeshStandardMaterial({ color: 0x16171b, roughness: 0.6, metalness: 0.1 });   // gloves / boots / belt seals
  const maskMat = new THREE.MeshStandardMaterial({ color: 0x26272c, roughness: 0.45, metalness: 0.2 });  // gas-mask shell
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x0a0e12, roughness: 0.12, metalness: 0.5, emissive: 0x123038, emissiveIntensity: 0.55 }); // dark glass, faint glow
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x6b6f76, roughness: 0.4, metalness: 0.7 });  // filter / tank trim

  // --- Animated limbs (live pivots; NOT baked into the body) ---
  const lLeg = suitLeg(-(hip / 2), legH, suitMat, rubber);
  const rLeg = suitLeg(hip / 2, legH, suitMat, rubber);
  const lArm = suitArm(-(shoulder / 2 + 0.055), torsoTop - 0.02, armH, suitMat, rubber);
  const rArm = suitArm(shoulder / 2 + 0.055, torsoTop - 0.02, armH, suitMat, rubber);
  g.add(lLeg, rLeg, lArm, rArm);
  const rHand = new THREE.Group(); rHand.position.set(0, -armH, 0); rArm.add(rHand); // weapon parents here

  // --- Static body, hood + gas-mask, gear: built then baked to ~1 mesh/material ---
  const body = new THREE.Group();
  // Tapered suit torso: wider chest over a narrower abdomen, with a rubber belt + a
  // shoulder yoke (the suit silhouette, not a plain box).
  const chest = bx(shoulder + 0.05, torsoH * 0.56, 0.3, suitMat); chest.position.set(0, legH + torsoH * 0.72, 0); body.add(chest);
  const abdo = bx(hip + 0.07, torsoH * 0.5, 0.27, suitMat); abdo.position.set(0, legH + torsoH * 0.27, 0); body.add(abdo);
  const belt = bx(hip + 0.1, 0.08, 0.31, rubber); belt.position.set(0, legH + 0.02, 0); body.add(belt);
  const yoke = bx(shoulder + 0.17, 0.13, 0.33, suitMat); yoke.position.set(0, torsoTop - 0.05, 0); body.add(yoke);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.1, 12), rubber); neck.position.set(0, torsoTop + 0.04, 0); body.add(neck);

  // Hood (suit) wrapping the head; dark gas-mask shell on the lower front.
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.205, 16, 14), suitMat);
  hood.scale.set(1.0, 1.14, 1.06); hood.position.set(0, headY, 0.015); body.add(hood);
  const mask = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12), maskMat);
  mask.scale.set(1, 0.96, 0.82); mask.position.set(0, headY - 0.02, -0.055); body.add(mask);
  // Panoramic VISOR: a wide, shallow dark-glass dome across the eyes (faint glow).
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 12), visorMat);
  visor.scale.set(1.32, 0.62, 0.7); visor.position.set(0, headY + 0.025, -0.12); body.add(visor);
  // Respirator filter on the lower front + a breathing hose curving down to the chest.
  const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.06, 0.1, 12), metalMat);
  filter.rotation.x = Math.PI / 2; filter.position.set(0, headY - 0.12, -0.14); body.add(filter);
  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.015, headY - 0.16, -0.16),
    new THREE.Vector3(0.1, headY - 0.3, -0.1),
    new THREE.Vector3(0.07, legH + torsoH * 0.74, -0.15),
  ]);
  const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 16, 0.02, 6, false), rubber); body.add(hose);

  // Twin air-tank backpack (the explorer's gear) — on the back of the yoke.
  for (const sx of [-1, 1]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.44, 12), metalMat);
    tank.position.set(sx * 0.1, legH + torsoH * 0.58, 0.22); body.add(tank);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), metalMat);
    cap.position.set(sx * 0.1, legH + torsoH * 0.58 + 0.22, 0.22); body.add(cap);
  }

  // Preset accents — small front-of-chest markers, since the suit COLOUR is the main
  // identity (survivor just wears the base explorer rig).
  if (preset === 'soldier') {
    const vest = bx(shoulder + 0.1, 0.4, 0.34, mat(darken(color, 0.45))); vest.position.set(0, legH + 0.24, -0.02); body.add(vest);
    for (const sx of [-1, 1]) { const pad = bx(0.16, 0.1, 0.2, rubber); pad.position.set(sx * (shoulder / 2 + 0.02), torsoTop - 0.04, 0); body.add(pad); }
  } else if (preset === 'medic') {
    const cm = mat(0xffffff);
    const v = bx(0.08, 0.24, 0.02, cm); v.position.set(0, legH + torsoH * 0.55, -0.16); body.add(v);
    const h = bx(0.22, 0.08, 0.02, cm); h.position.set(0, legH + torsoH * 0.55, -0.16); body.add(h);
  } else if (preset === 'detective') {
    for (const s of [-1, 1]) { const strap = bx(0.05, 0.52, 0.02, rubber); strap.position.set(0, legH + 0.26, -0.155); strap.rotation.z = s * 0.5; body.add(strap); }
  }

  g.add(bakeByMaterial(body)); // collapse all that static detail to ~1 mesh per material

  if (female) g.scale.setScalar(0.95);

  // Expose the swingable parts for the walk animation + the weapon hand anchor.
  g.userData.parts = { lLeg, rLeg, lArm, rArm, rHand };
  return g;
}

// A held weapon model, barrel pointing -Z (forward). The rifle has a barrel,
// handguard, magazine, pistol grip and a top scope sight. Pass { arms: true,
// armColor } for the first-person view-model (adds gloved hands + forearms).
export function buildWeaponModel(key, { arms = false, armColor = 0x4dc3ff } = {}) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x2b2b30, roughness: 0.5, metalness: 0.35 });
  const metal2 = new THREE.MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.55, metalness: 0.3 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.85 });

  if (key === 'rifle') {
    // ===== Original sci-fi BLASTER (in a DC-15-ish style, not a copy): a long
    //       ribbed/vented barrel, a top scope, an angular stock, dark worn metal
    //       with brass accents and a blue energy glow. =====
    const dark = new THREE.MeshStandardMaterial({ color: 0x24242a, roughness: 0.55, metalness: 0.55 });
    const mid = new THREE.MeshStandardMaterial({ color: 0x3b3b43, roughness: 0.5, metalness: 0.45 });
    const brass = new THREE.MeshStandardMaterial({ color: 0x6e5a32, roughness: 0.5, metalness: 0.6 });
    const black = new THREE.MeshStandardMaterial({ color: 0x161618, roughness: 0.85 });
    const glow = new THREE.MeshBasicMaterial({ color: 0x47b0ff }); // blue energy (unlit → reads as glowing)

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.34), dark); g.add(body);
    const topPlate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.3), mid); topPlate.position.set(0, 0.06, -0.02); g.add(topPlate);
    // Long barrel + ribbed cooling fins / vents.
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.56, 12), dark); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.01, -0.45); g.add(barrel);
    for (let z = -0.24; z >= -0.62; z -= 0.055) {
      const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12), z < -0.5 ? brass : mid);
      fin.rotation.x = Math.PI / 2; fin.position.set(0, 0.01, z); g.add(fin);
    }
    // Front emitter: flared brass tip + glowing blue ring.
    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.06, 12), brass); emitter.rotation.x = Math.PI / 2; emitter.position.set(0, 0.01, -0.66); g.add(emitter);
    const emitGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 12), glow); emitGlow.rotation.x = Math.PI / 2; emitGlow.position.set(0, 0.01, -0.7); g.add(emitGlow);
    // Glowing blue energy cell across the receiver.
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 10), glow); cell.rotation.z = Math.PI / 2; cell.position.set(0, -0.02, 0.05); g.add(cell);
    // Top scope (rear) on a riser, with a glowing lens.
    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.06), dark); riser.position.set(0, 0.09, 0.02); g.add(riser);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 12), mid); scope.rotation.x = Math.PI / 2; scope.position.set(0, 0.13, -0.03); g.add(scope);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 12), glow); lens.rotation.x = Math.PI / 2; lens.position.set(0, 0.13, -0.12); g.add(lens);
    // Angular stock (two angled plates).
    const stock1 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, 0.16), black); stock1.position.set(0, -0.02, 0.22); stock1.rotation.x = 0.12; g.add(stock1);
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 0.16), black); cheek.position.set(0, 0.06, 0.2); cheek.rotation.x = -0.16; g.add(cheek);
    // Angled pistol grip + trigger guard.
    const grip2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.15, 0.07), black); grip2.position.set(0, -0.11, 0.06); grip2.rotation.x = -0.28; g.add(grip2);
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.008, 6, 10), dark); guard.rotation.y = Math.PI / 2; guard.position.set(0, -0.05, 0.02); g.add(guard);
    // A brass detail band near the receiver.
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.03, 12), brass); band.rotation.x = Math.PI / 2; band.position.set(0, 0.01, -0.18); g.add(band);
  } else { // pistol
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.24), metal); slide.position.set(0, 0.01, -0.05); g.add(slide);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 0.16), metal2); frame.position.set(0, -0.03, -0.02); g.add(frame);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.07), grip); handle.position.set(0, -0.11, 0.05); handle.rotation.x = 0.2; g.add(handle);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.02, 0.02), grip); sight.position.set(0, 0.055, -0.13); g.add(sight);
  }

  if (arms) addViewArms(g, armColor, key);

  // An empty marker at the barrel tip so tracers/bolts start from the muzzle.
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, key === 'rifle' ? 0.01 : 0, key === 'rifle' ? -0.72 : -0.18);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

// First-person gloved hands + forearms gripping the weapon (sleeves tinted to
// the player's suit colour). Only added to the view-model, not third-person.
function addViewArms(g, armColor, key) {
  const sleeve = new THREE.MeshStandardMaterial({ color: armColor, roughness: 0.7 });
  const glove = new THREE.MeshStandardMaterial({ color: 0x33343c, roughness: 0.8 }); // grey, distinct from the black gun
  const forearm = (len) => new THREE.Mesh(new THREE.CapsuleGeometry(0.052, len, 4, 8), sleeve);
  const hand = (w, h, d) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glove);

  // Right (trigger) hand on the grip; forearm angles diagonally in from lower-right.
  const rHand = hand(0.1, 0.1, 0.14); rHand.position.set(0.01, -0.09, 0.03); g.add(rHand);
  const rArm = forearm(0.42); rArm.position.set(0.11, -0.22, 0.2); rArm.rotation.set(0.92, 0, -0.5); g.add(rArm);

  // Left (support) hand on the handguard; forearm angles diagonally in from lower-left.
  const lz = key === 'rifle' ? -0.2 : -0.05;
  const lHand = hand(0.1, 0.1, 0.11); lHand.position.set(-0.02, -0.05, lz); g.add(lHand);
  const lArm = forearm(0.42); lArm.position.set(-0.13, -0.2, lz + 0.28); lArm.rotation.set(0.92, 0, 0.55); g.add(lArm);
}

// A radial revive progress ring (billboarded), shown above a downed teammate.
// Returns the sprite plus a draw(progress) function (progress 0..1).
export function makeReviveRing() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;

  const material = new THREE.SpriteMaterial({
    map: texture, transparent: true, depthWrite: false, depthTest: false, // a beacon — visible through walls
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.7, 0.7, 1);

  function draw(progress) {
    const c = size / 2, r = size * 0.36, lw = 14;
    ctx.clearRect(0, 0, size, size);
    ctx.lineCap = 'round';

    // dark backing + faint full track
    ctx.lineWidth = lw + 4; ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke();

    // progress arc, clockwise from the top
    const start = -Math.PI / 2;
    ctx.strokeStyle = progress >= 1 ? '#4dff7a' : '#ffd24d';
    ctx.beginPath(); ctx.arc(c, c, r, start, start + Math.max(0.001, progress) * Math.PI * 2); ctx.stroke();

    // centre medical cross (red while down, green when full)
    ctx.fillStyle = progress >= 1 ? '#4dff7a' : '#ff5a5a';
    const cw = 10, cl = 30;
    ctx.fillRect(c - cw / 2, c - cl / 2, cw, cl);
    ctx.fillRect(c - cl / 2, c - cw / 2, cl, cw);

    texture.needsUpdate = true;
  }
  draw(0);
  return { sprite, draw };
}

// Floating nametag sprite (always faces the camera), in the player's colour.
export function makeNametag(name, color) {
  const fontSize = 48;
  const pad = 18;
  const canvas = document.createElement('canvas');
  let ctx = canvas.getContext('2d');
  ctx.font = `bold ${fontSize}px system-ui, sans-serif`;
  const textW = Math.ceil(ctx.measureText(name).width);

  canvas.width = textW + pad * 2;
  canvas.height = fontSize + pad * 2;
  ctx = canvas.getContext('2d');
  ctx.font = `bold ${fontSize}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
  ctx.strokeText(name, canvas.width / 2, canvas.height / 2);
  ctx.fillStyle = '#' + new THREE.Color(color).getHexString();
  ctx.fillText(name, canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;

  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  const heightMeters = 0.32;
  sprite.scale.set(heightMeters * (canvas.width / canvas.height), heightMeters, 1);
  return sprite;
}
