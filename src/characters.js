// characters.js — the character preset system (detective/soldier/medic/survivor,
// male/female, recolored by the player's colour), a held weapon model, and the
// floating nametag. Limbs hang from hip/shoulder PIVOT groups so they can be
// swung for a simple walk animation (see player.js).
//
// All placeholders — swappable for real rigged models later.
import * as THREE from 'three';

export const CHARACTER_PRESETS = [
  { key: 'detective', name: 'Detective', blurb: 'Calm, observant' },
  { key: 'soldier',   name: 'Soldier',   blurb: 'Tough, front-line' },
  { key: 'medic',     name: 'Medic',     blurb: 'Support, healing' },
  { key: 'survivor',  name: 'Survivor',  blurb: 'Scrappy underdog' },
];

const SKIN = 0xd9a273;

function mat(color, roughness = 0.75) {
  return new THREE.MeshStandardMaterial({ color, roughness });
}
function box(w, h, d, color) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
}
function darken(hex, factor) {
  return new THREE.Color(hex).multiplyScalar(factor).getHex();
}

// A limb that hangs from a pivot, so rotating the pivot swings it naturally.
function limb(pivotX, pivotY, w, h, d, color) {
  const pivot = new THREE.Group();
  pivot.position.set(pivotX, pivotY, 0);
  const mesh = box(w, h, d, color);
  mesh.position.y = -h / 2; // hang downward from the pivot
  pivot.add(mesh);
  return pivot;
}

// Build a character standing on the floor (feet at y=0), facing -Z, ~1.75m tall.
// Animatable parts are stored on group.userData.parts.
export function buildCharacter({ preset = 'survivor', variant = 'male', color = 0xffffff } = {}) {
  const g = new THREE.Group();
  const female = variant === 'female';
  const shoulder = female ? 0.42 : 0.52;

  const legH = 0.8, torsoH = 0.62;
  const torsoTop = legH + torsoH; // 1.42
  const headY = torsoTop + 0.18;  // 1.6
  const legColor = 0x33343a;
  const armH = 0.58;

  // Legs + arms hang from pivots (hip / shoulder).
  const lLeg = limb(-0.13, legH, 0.18, legH, 0.22, legColor);
  const rLeg = limb(0.13, legH, 0.18, legH, 0.22, legColor);
  const lArm = limb(-(shoulder / 2 + 0.08), torsoTop, 0.12, armH, 0.16, color);
  const rArm = limb(shoulder / 2 + 0.08, torsoTop, 0.12, armH, 0.16, color);
  g.add(lLeg, rLeg, lArm, rArm);

  // Right-hand anchor at the TIP of the right arm. A weapon parents to this so it
  // looks genuinely held — it follows the arm wherever it's posed.
  const rHand = new THREE.Group();
  rHand.position.set(0, -armH, 0);
  rArm.add(rHand);

  // Torso (clothing — tinted by the player's colour)
  const torso = box(shoulder, torsoH, 0.28, color);
  torso.position.set(0, legH + torsoH / 2, 0);
  g.add(torso);

  // Head + a dark "face" strip on the front
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), mat(SKIN));
  head.position.set(0, headY, 0);
  g.add(head);
  const face = box(0.2, 0.05, 0.02, 0x26242a);
  face.position.set(0, headY + 0.02, -0.17);
  g.add(face);

  // Preset-specific extras
  if (preset === 'detective') {
    const hatColor = 0x2c2620;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 16), mat(hatColor));
    brim.position.set(0, headY + 0.16, 0); g.add(brim);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.16, 16), mat(hatColor));
    crown.position.set(0, headY + 0.25, 0); g.add(crown);
    const coat = box(shoulder + 0.06, 0.5, 0.34, darken(color, 0.7));
    coat.position.set(0, legH + 0.1, 0); g.add(coat);
  } else if (preset === 'soldier') {
    const gear = 0x4a4a40;
    const lp = box(0.16, 0.12, 0.24, gear); lp.position.set(-(shoulder / 2 + 0.05), torsoTop - 0.04, 0);
    const rp = box(0.16, 0.12, 0.24, gear); rp.position.set(shoulder / 2 + 0.05, torsoTop - 0.04, 0);
    g.add(lp, rp);
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(gear)
    );
    helmet.position.set(0, headY + 0.06, 0); g.add(helmet);
  } else if (preset === 'medic') {
    const cross = 0xffffff;
    const v = box(0.08, 0.22, 0.02, cross); v.position.set(0, legH + torsoH - 0.12, -0.15);
    const h = box(0.22, 0.08, 0.02, cross); h.position.set(0, legH + torsoH - 0.12, -0.15);
    g.add(v, h);
    const band = box(0.38, 0.06, 0.38, cross); band.position.set(0, headY + 0.05, 0); g.add(band);
  } else { // survivor — simple cap
    const capColor = darken(color, 0.6);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(capColor)
    );
    cap.position.set(0, headY + 0.06, 0); g.add(cap);
    const bill = box(0.22, 0.04, 0.16, capColor); bill.position.set(0, headY + 0.06, -0.18); g.add(bill);
  }

  if (female) {
    const tail = box(0.1, 0.3, 0.1, 0x3a2a1a); tail.position.set(0, headY - 0.05, 0.17);
    g.add(tail);
    g.scale.setScalar(0.94);
  }

  // Expose the swingable parts for the walk animation + the weapon hand anchor.
  g.userData.parts = { lLeg, rLeg, lArm, rArm, rHand };
  return g;
}

// A simple held weapon model (third-person), barrel pointing -Z (forward).
export function buildWeaponModel(key) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x2b2b30, roughness: 0.5, metalness: 0.25 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.85 });

  if (key === 'rifle') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.10, 0.55), metal); body.position.set(0, 0, -0.12); g.add(body);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.16), grip); stock.position.set(0, -0.02, 0.18); g.add(stock);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.08), grip); handle.position.set(0, -0.10, 0.0); g.add(handle);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.06), grip); mag.position.set(0, -0.13, -0.10); g.add(mag);
  } else { // pistol
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.10, 0.22), metal); body.position.set(0, 0, -0.05); g.add(body);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.07), grip); handle.position.set(0, -0.11, 0.05); g.add(handle);
  }

  // An empty marker at the barrel tip so tracers can start from the muzzle.
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, key === 'rifle' ? -0.42 : -0.18);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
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
