// interactables.js — props the player can USE by pressing interact (E / A) when
// close, plus framed wall paintings. All meshes are parented to the level group
// (disposed with the level). Paintings are ORIGINAL canvas art (the references/
// folder has no real paintings, and the spec forbids shipping copyrighted art) —
// but makeFramedPainting also accepts a { url } so real images dropped into
// public/art/ can be swapped in from the PAINTINGS list.
import * as THREE from 'three';

// ===================== interaction manager =====================
// Drives every interactable each frame: ticks animations, and on a fresh interact
// press fires the nearest one in range. Stage-swappable via set().
export class Interactables {
  constructor(audio) {
    this.audio = audio;
    this.list = [];
    this._prev = []; // per-player interact edge state
  }
  set(list) { this.list = list || []; this._prev = []; }

  // Nearest usable item to a point, within that item's range (for the HUD prompt).
  nearest(px, pz) {
    let best = null, bestD = Infinity;
    for (const it of this.list) {
      const d = Math.hypot(px - it.x, pz - it.z);
      if (d <= it.radius && d < bestD) { best = it; bestD = d; }
    }
    return best;
  }

  update(dt, players, inputs) {
    for (const it of this.list) it.tick?.(dt);
    for (let i = 0; i < players.length; i++) {
      const pl = players[i];
      if (pl.downed) { this._prev[i] = false; continue; }
      const pressing = !!(inputs && inputs[i] && inputs[i].interact);
      const fresh = pressing && !this._prev[i];
      this._prev[i] = pressing;
      if (!fresh) continue;
      const it = this.nearest(pl.body.position.x, pl.body.position.z);
      if (it) it.use({ audio: this.audio });
    }
  }
}

// ===================== interactive props =====================
// Each factory returns a descriptor: { group, radius, prompt, solid, collideR?,
// use(ctx), tick(dt) }. The placer (decorations.js) sets .x/.z after positioning.

// Wall button — press to play a funny sound and flash its light.
export function makeWallButton(variant = 0) {
  const blue = variant === 1;
  const g = new THREE.Group();
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.44, 0.07),
    new THREE.MeshStandardMaterial({ color: 0x26262c, metalness: 0.45, roughness: 0.55 })
  );
  g.add(plate);
  const btnMat = new THREE.MeshStandardMaterial({
    color: blue ? 0x3aa0ff : 0xff5040,
    emissive: blue ? 0x10304a : 0x4a1408, emissiveIntensity: 0.7, roughness: 0.4,
  });
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 18), btnMat);
  btn.rotation.x = Math.PI / 2; btn.position.set(0, -0.03, 0.055); g.add(btn);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff0a0, emissive: 0xffcc40, emissiveIntensity: 0.15 });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), lampMat);
  lamp.position.set(0, 0.16, 0.05); g.add(lamp);

  let flash = 0;
  return {
    group: g, radius: 2.1, prompt: 'Press E — button', solid: false,
    use(ctx) { flash = 1; if (blue) ctx.audio?.button2?.(); else ctx.audio?.button1?.(); },
    tick(dt) {
      if (flash > 0) flash = Math.max(0, flash - dt * 2.2);
      lampMat.emissiveIntensity = 0.15 + flash * 3.2;   // the "flashing light"
      btnMat.emissiveIntensity = 0.7 + flash * 1.6;
      btn.position.z = 0.055 - (flash > 0.45 ? 0.025 : 0); // depresses while pressed
    },
  };
}

// Old radio — press to tune in a creepy "station"; tuning light flickers while on.
export function makeRadio() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.26, 0.2),
    new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.7 })
  );
  body.position.y = 0.13; g.add(body);
  const grille = new THREE.Mesh(
    new THREE.PlaneGeometry(0.16, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x161410, roughness: 1 })
  );
  grille.position.set(-0.09, 0.13, 0.101); g.add(grille);
  const knobMat = new THREE.MeshStandardMaterial({ color: 0x222018, roughness: 0.5, metalness: 0.5 });
  for (const ky of [0.18, 0.08]) {
    const k = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 12), knobMat);
    k.rotation.x = Math.PI / 2; k.position.set(0.12, ky, 0.1); g.add(k);
  }
  const tuneMat = new THREE.MeshStandardMaterial({ color: 0x9bff9b, emissive: 0x113311, emissiveIntensity: 0.2 });
  const tune = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.012), tuneMat);
  tune.position.set(0.08, 0.205, 0.101); g.add(tune);
  const ant = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.004, 0.42, 6),
    new THREE.MeshStandardMaterial({ color: 0xaaaaaa, metalness: 0.7, roughness: 0.3 })
  );
  ant.position.set(0.17, 0.34, -0.05); ant.rotation.z = -0.4; g.add(ant);

  let on = false, t = 0;
  return {
    group: g, radius: 1.9, prompt: 'Press E — radio', box: { hx: 0.22, hz: 0.11, top: 0.27 },
    use(ctx) { on = !on; if (on) ctx.audio?.radio?.(); },
    tick(dt) {
      t += dt;
      tuneMat.emissiveIntensity = on ? 0.4 + 0.8 * (0.5 + 0.5 * Math.sin(t * 6)) : 0.2;
    },
  };
}

// Old CRT TV — press to switch on; the screen shows scrolling static and flickers.
export function makeTV() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.46, 0.44),
    new THREE.MeshStandardMaterial({ color: 0x2b2b30, roughness: 0.6, metalness: 0.2 })
  );
  body.position.y = 0.33; g.add(body);
  const legMat = new THREE.MeshStandardMaterial({ color: 0x18181c, roughness: 0.8 });
  for (const sx of [-0.22, 0.22]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.05), legMat);
    l.position.set(sx, 0.06, 0.12); g.add(l);
  }
  const staticTex = tvStaticTexture();
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x000000, map: staticTex, emissive: 0xffffff, emissiveMap: staticTex, emissiveIntensity: 0, roughness: 0.9,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.34), screenMat);
  screen.position.set(0, 0.34, 0.221); g.add(screen);
  const knobMat = new THREE.MeshStandardMaterial({ color: 0x111114, roughness: 0.5 });
  for (const ky of [0.42, 0.30]) {
    const k = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 10), knobMat);
    k.rotation.x = Math.PI / 2; k.position.set(0.265, ky, 0.18); g.add(k);
  }

  let on = false, t = 0;
  return {
    group: g, radius: 2.0, prompt: 'Press E — TV', box: { hx: 0.31, hz: 0.23, top: 0.56 },
    use(ctx) { on = !on; if (on) ctx.audio?.radio?.(); },
    tick(dt) {
      t += dt;
      if (on) {
        const flick = 0.65 + 0.5 * Math.abs(Math.sin(t * 26)) + (Math.random() < 0.08 ? 0.7 : 0);
        screenMat.emissiveIntensity = flick;
        staticTex.offset.y = (staticTex.offset.y + dt * 2.5) % 1; // scroll the snow
      } else {
        screenMat.emissiveIntensity = 0;
      }
    },
  };
}

function tvStaticTexture() {
  const s = 64, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  const img = x.createImageData(s, s);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255 | 0;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ===================== framed paintings =====================
const _texCache = {};
function imageTexture(url) {
  if (_texCache[url]) return _texCache[url];
  const t = new THREE.TextureLoader().load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  _texCache[url] = t;
  return t;
}

// spec = { title, creepy, w, h, paint?(canvas painter), url?(image in public/) }
export function makeFramedPainting(spec) {
  const w = spec.w || 0.95, h = spec.h || 1.2;
  let tex;
  if (spec.url) tex = imageTexture(spec.url);
  else { tex = new THREE.CanvasTexture(spec.paint()); tex.colorSpace = THREE.SRGBColorSpace; }

  const g = new THREE.Group();
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.14, h + 0.14, 0.06),
    new THREE.MeshStandardMaterial({
      color: spec.creepy ? 0x1c140c : 0x4a3414, roughness: 0.6, metalness: 0.35,
      emissive: spec.creepy ? 0x040302 : 0x140d04, emissiveIntensity: 0.35,
    })
  );
  g.add(frame);
  const pic = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 })
  );
  pic.position.z = 0.035; g.add(pic);
  g.userData.painting = spec.title;
  return g;
}

// ---- original canvas painters (no copyrighted art) ----
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function vignette(x, w, h, strength) {
  const v = x.createRadialGradient(w / 2, h * 0.45, w * 0.2, w / 2, h * 0.55, h * 0.7);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${strength})`);
  x.fillStyle = v; x.fillRect(0, 0, w, h);
}
function craquelure(x, w, h, n) { // faint age cracks
  x.strokeStyle = 'rgba(0,0,0,0.10)'; x.lineWidth = 1;
  for (let k = 0; k < n; k++) {
    x.beginPath(); let px = Math.random() * w, py = Math.random() * h; x.moveTo(px, py);
    for (let s = 0; s < 4; s++) { px += (Math.random() - 0.5) * 40; py += (Math.random() - 0.5) * 40; x.lineTo(px, py); }
    x.stroke();
  }
}

// Classic — a Renaissance-style seated portrait (original).
function paintPortrait() {
  const W = 360, H = 460, c = makeCanvas(W, H), x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#41382a'); bg.addColorStop(1, '#15110a');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.fillStyle = '#55563f'; x.fillRect(0, 250, W, 26);            // distant landscape band
  x.fillStyle = '#2a1f14'; x.beginPath(); x.moveTo(180, 215); x.lineTo(312, H); x.lineTo(48, H); x.closePath(); x.fill(); // robe
  x.fillStyle = '#3a2c1a'; x.beginPath(); x.ellipse(180, 300, 118, 86, 0, 0, Math.PI * 2); x.fill();      // shoulders
  x.fillStyle = '#dcb78f'; x.fillRect(164, 188, 32, 42);          // neck
  x.beginPath(); x.ellipse(180, 158, 54, 66, 0, 0, Math.PI * 2); x.fillStyle = '#e6c198'; x.fill();         // face
  x.fillStyle = '#241a10'; x.beginPath(); x.ellipse(180, 118, 62, 52, 0, Math.PI, 0); x.fill();             // hair top
  x.beginPath(); x.ellipse(132, 165, 16, 44, 0, 0, Math.PI * 2); x.ellipse(228, 165, 16, 44, 0, 0, Math.PI * 2); x.fill(); // hair sides
  x.fillStyle = '#3a2a1a'; x.beginPath(); x.ellipse(162, 158, 6, 4, 0, 0, Math.PI * 2); x.ellipse(198, 158, 6, 4, 0, 0, Math.PI * 2); x.fill(); // eyes
  x.strokeStyle = '#7a5238'; x.lineWidth = 2; x.beginPath(); x.arc(180, 178, 15, 0.18 * Math.PI, 0.82 * Math.PI); x.stroke();   // faint smile
  vignette(x, W, H, 0.62); craquelure(x, W, H, 18);
  return c;
}

// Classic — rolling hills, low sun, lone tree.
function paintLandscape() {
  const W = 460, H = 340, c = makeCanvas(W, H), x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, H * 0.62); sky.addColorStop(0, '#caa86a'); sky.addColorStop(1, '#e7c98c');
  x.fillStyle = sky; x.fillRect(0, 0, W, H * 0.62);
  x.fillStyle = '#f3e3ad'; x.beginPath(); x.arc(W * 0.7, H * 0.34, 34, 0, Math.PI * 2); x.fill(); // sun
  x.fillStyle = '#7c7a4a'; x.beginPath(); x.moveTo(0, 230); x.quadraticCurveTo(W * 0.3, 180, W, 245); x.lineTo(W, H); x.lineTo(0, H); x.fill();
  x.fillStyle = '#5c5a32'; x.beginPath(); x.moveTo(0, 270); x.quadraticCurveTo(W * 0.55, 230, W, 290); x.lineTo(W, H); x.lineTo(0, H); x.fill();
  x.strokeStyle = '#2a2410'; x.lineWidth = 7; x.beginPath(); x.moveTo(95, 300); x.lineTo(92, 235); x.stroke(); // trunk
  x.fillStyle = '#3a3a1c'; x.beginPath(); x.arc(92, 222, 34, 0, Math.PI * 2); x.fill();                        // canopy
  vignette(x, W, H, 0.5); craquelure(x, W, H, 14);
  return c;
}

// Classic-but-ominous — still life with a skull (memento mori), bridges the two.
function paintStillLife() {
  const W = 380, H = 320, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#1b160f'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#2e2417'; x.fillRect(0, 235, W, H - 235);                 // table
  x.fillStyle = '#caa15a'; x.beginPath(); x.ellipse(120, 250, 60, 22, 0, 0, Math.PI * 2); x.fill(); // brass plate
  x.fillStyle = '#7a2222'; x.beginPath(); x.arc(108, 238, 18, 0, Math.PI * 2); x.arc(140, 242, 16, 0, Math.PI * 2); x.fill(); // fruit
  x.fillStyle = '#d8cdba'; x.beginPath(); x.ellipse(265, 235, 42, 38, 0, 0, Math.PI * 2); x.fill(); // skull cranium
  x.fillStyle = '#d8cdba'; x.fillRect(243, 250, 44, 30);
  x.fillStyle = '#120e09'; x.beginPath(); x.arc(252, 238, 9, 0, Math.PI * 2); x.arc(279, 238, 9, 0, Math.PI * 2); x.fill(); // eye sockets
  x.fillRect(261, 250, 8, 14);                                            // nasal cavity
  x.strokeStyle = '#3a2a1a'; x.lineWidth = 2; for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(248 + i * 9, 268); x.lineTo(248 + i * 9, 280); x.stroke(); } // teeth
  vignette(x, W, H, 0.7); craquelure(x, W, H, 16);
  return c;
}

// Creepy — a pale face with hollow eyes surfacing from the dark.
function paintWatcher() {
  const W = 340, H = 440, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#070707'; x.fillRect(0, 0, W, H);
  const f = x.createRadialGradient(170, 210, 20, 170, 220, 150);
  f.addColorStop(0, '#b9b2a6'); f.addColorStop(0.7, '#52504a'); f.addColorStop(1, 'rgba(7,7,7,0)');
  x.fillStyle = f; x.beginPath(); x.ellipse(170, 215, 95, 130, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#000'; x.beginPath(); x.ellipse(138, 195, 17, 26, 0, 0, Math.PI * 2); x.ellipse(202, 195, 17, 26, 0, 0, Math.PI * 2); x.fill(); // hollow eyes
  x.strokeStyle = '#1a1a1a'; x.lineWidth = 3; x.beginPath(); x.moveTo(150, 300); x.quadraticCurveTo(170, 310, 190, 300); x.stroke(); // thin mouth
  vignette(x, W, H, 0.8);
  return c;
}

// Creepy — a wide grin and a scrawled question (matches the in-game graffiti).
function paintSmile() {
  const W = 360, H = 360, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#0d0b0a'; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(120,14,14,0.85)'; x.lineWidth = 10; x.lineCap = 'round';
  x.beginPath(); x.arc(180, 170, 86, 0.12 * Math.PI, 0.88 * Math.PI); x.stroke();       // mouth
  for (let i = 0; i <= 5; i++) { const tx = 110 + i * 28; x.beginPath(); x.moveTo(tx, 188); x.lineTo(tx, 232); x.stroke(); } // teeth
  x.fillStyle = 'rgba(120,14,14,0.85)'; x.beginPath(); x.arc(132, 120, 13, 0, Math.PI * 2); x.arc(228, 120, 13, 0, Math.PI * 2); x.fill(); // eyes
  x.fillStyle = '#9a1010'; x.font = '900 30px "Trebuchet MS", sans-serif'; x.textAlign = 'center';
  x.fillText('DO YOU TRUST ME?', 180, 300);
  vignette(x, W, H, 0.55);
  return c;
}

// Creepy — a dark figure silhouetted in a lit doorway at the end of a hall.
function paintShadowFigure() {
  const W = 320, H = 430, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#080808'; x.fillRect(0, 0, W, H);
  const glow = x.createLinearGradient(0, 0, 0, H); glow.addColorStop(0, '#3a2f18'); glow.addColorStop(1, '#0a0805');
  x.fillStyle = glow; x.fillRect(118, 70, 84, 300);                  // doorway light
  x.fillStyle = '#1b160c'; x.fillRect(108, 60, 12, 320); x.fillRect(200, 60, 12, 320); // door frame
  x.fillStyle = '#020202'; x.beginPath(); x.ellipse(160, 150, 24, 30, 0, 0, Math.PI * 2); x.fill();   // head
  x.fillRect(132, 170, 56, 180);                                     // body silhouette
  vignette(x, W, H, 0.82);
  return c;
}

// The painting catalogue — a classic + funny + creepy mix; decorations.js hangs a
// few per stage. The classics are real public-domain images in public/art/ (frame
// w/h matches each scan's aspect so nothing stretches); the creepy ones are our
// own procedural canvas art. (paintPortrait/paintLandscape/paintStillLife above
// stay defined as ready-made fallbacks if you ever want more procedural classics.)
export const PAINTINGS = [
  // Classic masterpieces (public domain — real images)
  { title: 'Girl with a Pearl Earring', creepy: false, w: 0.93, h: 1.1, url: '/art/pearl_earring.jpg' },
  { title: 'The Starry Night',           creepy: false, w: 0.83, h: 1.1, url: '/art/starry_night.jpg' },
  { title: 'American Gothic',            creepy: false, w: 0.92, h: 1.1, url: '/art/american_gothic.jpg' },
  { title: 'The Scream',                 creepy: true,  w: 0.88, h: 1.1, url: '/art/the_scream.jpg' }, // iconic + eerie
  // Creepy originals (procedural) for contrast
  { title: 'The Watcher',      creepy: true, w: 0.85, h: 1.1,  paint: paintWatcher },
  { title: 'Do You Trust Me?', creepy: true, w: 0.95, h: 0.95, paint: paintSmile },
  { title: 'The Doorway',      creepy: true, w: 0.8,  h: 1.1,  paint: paintShadowFigure },
  // Personal / funny photos (real images in public/art/). Each frame's w:h is set
  // to the image's pixel aspect (height normalized to 1.1) so nothing stretches.
  { title: 'At the Mall',   creepy: false, w: 0.83, h: 1.1, url: '/art/friend_mall.jpg' },    // 960x1280
  { title: 'In Blue',       creepy: false, w: 0.83, h: 1.1, url: '/art/friend_blue.jpg' },    // 960x1280
  { title: 'The Mugshot',   creepy: true,  w: 0.35, h: 1.1, url: '/art/friend_mugshot.jpg' }, // 384x1191 (tall)
  { title: 'Malik',         creepy: false, w: 0.93, h: 1.1, url: '/art/malik.jpg' },          // 276x326
  { title: 'Al-Zubair',     creepy: false, w: 1.05, h: 1.1, url: '/art/alzubair.jpg' },       // 228x240
  { title: 'Subject 4034',  creepy: true,  w: 0.67, h: 1.1, url: '/art/friend_4034.jpg' },    // 210x346
  { title: 'In Yellow',     creepy: false, w: 0.59, h: 1.1, url: '/art/friend_yellow.jpg' },  // 197x368
  { title: 'Shrek',         creepy: false, w: 1.12, h: 1.1, url: '/art/shrek.jpg' },          // 663x650
  { title: 'Mona, Smoking', creepy: true,  w: 0.74, h: 1.1, url: '/art/mona_smoking.jpg' },   // 670x1000
];
