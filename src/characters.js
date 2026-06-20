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

function mat(color, roughness = 0.75) {
  return new THREE.MeshStandardMaterial({ color, roughness });
}
function darken(hex, factor) {
  return new THREE.Color(hex).multiplyScalar(factor).getHex();
}
const bx = (w, h, d, material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);

// A suit leg/arm that hangs from a pivot (so rotating the pivot swings it for the
// walk animation), with a dark boot/glove cap at the end.
function suitLimb(pivotX, pivotY, w, d, len, capLen, suitMat, capMat) {
  const pivot = new THREE.Group();
  pivot.position.set(pivotX, pivotY, 0);
  const limbLen = len - capLen;
  const limbMesh = bx(w, limbLen, d, suitMat); limbMesh.position.y = -limbLen / 2;
  const cap = bx(w * 1.08, capLen, d * 1.18, capMat); cap.position.set(0, -limbLen - capLen / 2, d * 0.1);
  pivot.add(limbMesh, cap);
  return pivot;
}

// Build a HAZMAT EXPLORER standing on the floor (feet at y=0), facing -Z, ~1.8m
// tall: full-body suit tinted the player's colour, hood + gas-mask (dark lenses +
// respirator) covering the face, dark boots/gloves. Low-poly + shared materials
// to stay cheap across 3 split-screen views. Animatable parts in userData.parts.
export function buildCharacter({ preset = 'survivor', variant = 'male', color = 0xffffff } = {}) {
  const g = new THREE.Group();
  const female = variant === 'female';
  const shoulder = female ? 0.44 : 0.54;
  const legH = 0.8, torsoH = 0.62, armH = 0.58;
  const torsoTop = legH + torsoH; // 1.42
  const headY = torsoTop + 0.2;   // ~1.62

  // Shared materials (a handful per character, reused across its meshes).
  const suitMat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x191a1f, roughness: 0.85 }); // boots/gloves/straps
  const maskMat = new THREE.MeshStandardMaterial({ color: 0x232429, roughness: 0.5, metalness: 0.12 });
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x0b0d11, roughness: 0.2, metalness: 0.18 });

  // Legs (suit + boots) and arms (suit + gloves) hang from pivots.
  const lLeg = suitLimb(-0.14, legH, 0.21, 0.25, legH, 0.15, suitMat, darkMat);
  const rLeg = suitLimb(0.14, legH, 0.21, 0.25, legH, 0.15, suitMat, darkMat);
  const lArm = suitLimb(-(shoulder / 2 + 0.07), torsoTop, 0.15, 0.17, armH, 0.13, suitMat, darkMat);
  const rArm = suitLimb(shoulder / 2 + 0.07, torsoTop, 0.15, 0.17, armH, 0.13, suitMat, darkMat);
  g.add(lLeg, rLeg, lArm, rArm);

  // Right-hand anchor at the tip of the right arm (a weapon parents here).
  const rHand = new THREE.Group(); rHand.position.set(0, -armH, 0); rArm.add(rHand);

  // Baggy suit torso.
  const torso = bx(shoulder + 0.04, torsoH, 0.32, suitMat); torso.position.set(0, legH + torsoH / 2, 0); g.add(torso);

  // Neck seal between torso and hood.
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.17, 0.13, 12), mat(darken(color, 0.7)));
  neck.position.set(0, torsoTop + 0.03, 0); g.add(neck);

  // Hood (suit) + gas mask (dark face with two round lenses + a respirator filter).
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 14), suitMat);
  hood.position.set(0, headY, 0); hood.scale.set(1.0, 1.12, 1.0); g.add(hood);
  const maskFace = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), maskMat);
  maskFace.scale.set(1, 0.95, 0.74); maskFace.position.set(0, headY - 0.03, -0.07); g.add(maskFace);
  for (const sx of [-1, 1]) {
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 14), lensMat);
    lens.rotation.x = Math.PI / 2; lens.position.set(sx * 0.072, headY + 0.01, -0.185); g.add(lens);
  }
  const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.072, 0.13, 12), maskMat);
  filter.rotation.x = Math.PI / 2; filter.position.set(0, headY - 0.1, -0.15); g.add(filter);

  // Preset accents — small, since the suit COLOUR is the main identity.
  if (preset === 'soldier') {
    const vest = bx(shoulder + 0.1, 0.42, 0.36, mat(darken(color, 0.45))); vest.position.set(0, legH + 0.22, 0); g.add(vest);
    for (const sx of [-1, 1]) { const pad = bx(0.17, 0.1, 0.21, darkMat); pad.position.set(sx * (shoulder / 2 + 0.03), torsoTop - 0.03, 0); g.add(pad); }
  } else if (preset === 'medic') {
    const cm = mat(0xffffff);
    const v = bx(0.08, 0.24, 0.02, cm); v.position.set(0, legH + torsoH / 2, -0.18);
    const h = bx(0.22, 0.08, 0.02, cm); h.position.set(0, legH + torsoH / 2, -0.18);
    g.add(v, h);
  } else if (preset === 'detective') {
    for (const s of [-1, 1]) { const strap = bx(0.05, 0.52, 0.02, darkMat); strap.position.set(0, legH + 0.25, -0.17); strap.rotation.z = s * 0.5; g.add(strap); }
  } else { // survivor — a small backpack
    const pack = bx(0.34, 0.42, 0.2, mat(darken(color, 0.5))); pack.position.set(0, legH + 0.32, 0.24); g.add(pack);
  }

  if (female) g.scale.setScalar(0.95);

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
