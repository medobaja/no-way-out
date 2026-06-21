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
    group: g, radius: 2.1, prompt: 'Press ○ — button', solid: false,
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
    group: g, radius: 1.9, prompt: 'Press ○ — radio', box: { hx: 0.22, hz: 0.11, top: 0.27 },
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
    group: g, radius: 2.0, prompt: 'Press ○ — TV', box: { hx: 0.31, hz: 0.23, top: 0.56 },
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

// ---- generated original canvas painters (varied styles; hung via PAINTINGS) ----
function paintPortrait_Noblewoman() {
  const W = 360, H = 470, c = makeCanvas(W, H), x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#2a2018'); bg.addColorStop(1, '#0c0906');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.fillStyle = '#3a1414'; x.beginPath(); x.moveTo(196, 250); x.lineTo(330, H); x.lineTo(70, H); x.closePath(); x.fill();
  x.fillStyle = '#511c1c'; x.beginPath(); x.ellipse(196, 320, 120, 80, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#1a1009'; x.beginPath(); x.ellipse(196, 300, 78, 60, 0, Math.PI, 0); x.fill();
  x.fillStyle = '#e7c79c'; x.fillRect(178, 200, 30, 44);
  const fl = x.createRadialGradient(178, 150, 8, 188, 168, 80); fl.addColorStop(0, '#f0d2a8'); fl.addColorStop(1, '#b88a5e');
  x.fillStyle = fl; x.beginPath(); x.ellipse(192, 162, 50, 64, 0.06, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#23160c'; x.beginPath(); x.ellipse(192, 116, 56, 46, 0, Math.PI, 0); x.fill();
  x.beginPath(); x.ellipse(146, 168, 15, 48, 0.1, 0, Math.PI * 2); x.ellipse(238, 170, 13, 44, -0.1, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#3a2616'; x.beginPath(); x.ellipse(174, 162, 5.5, 3.6, 0, 0, Math.PI * 2); x.ellipse(210, 160, 5.5, 3.6, 0, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#7a4a30'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(194, 168); x.quadraticCurveTo(190, 184, 196, 188); x.stroke();
  x.strokeStyle = '#883a3a'; x.lineWidth = 2.4; x.beginPath(); x.arc(193, 196, 12, 0.2 * Math.PI, 0.8 * Math.PI); x.stroke();
  x.fillStyle = 'rgba(220,170,130,0.28)'; x.beginPath(); x.ellipse(170, 178, 12, 16, 0, 0, Math.PI * 2); x.fill();
  vignette(x, W, H, 0.6); craquelure(x, W, H, 18);
  return c;
}

function paintPortrait_BaroqueGentleman() {
  const W = 360, H = 470, c = makeCanvas(W, H), x = c.getContext('2d');
  const bg = x.createRadialGradient(180, 150, 30, 180, 200, 300); bg.addColorStop(0, '#241c12'); bg.addColorStop(1, '#080604');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.fillStyle = '#1a120a'; x.beginPath(); x.moveTo(180, 260); x.lineTo(326, H); x.lineTo(34, H); x.closePath(); x.fill();
  x.fillStyle = '#0f0a06'; x.beginPath(); x.ellipse(180, 330, 130, 78, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#e9e3d4'; x.beginPath(); x.ellipse(180, 256, 86, 30, 0, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#b9b2a0'; x.lineWidth = 2; for (let i = 0; i < 14; i++) { const a = Math.PI + i / 13 * Math.PI; x.beginPath(); x.moveTo(180 + Math.cos(a) * 40, 256 + Math.sin(a) * 14); x.lineTo(180 + Math.cos(a) * 84, 256 + Math.sin(a) * 28); x.stroke(); }
  x.fillStyle = '#dcb98c'; x.fillRect(166, 218, 28, 30);
  const fl = x.createRadialGradient(172, 150, 8, 180, 168, 78); fl.addColorStop(0, '#edca9c'); fl.addColorStop(1, '#a87c52');
  x.fillStyle = fl; x.beginPath(); x.ellipse(180, 158, 50, 62, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#2a1c0f'; x.beginPath(); x.ellipse(180, 112, 54, 40, 0, Math.PI, 0); x.fill();
  x.fillStyle = '#3a2818'; x.beginPath(); x.moveTo(150, 196); x.quadraticCurveTo(180, 252, 210, 196); x.quadraticCurveTo(180, 214, 150, 196); x.fill();
  x.fillStyle = '#3a2818'; x.fillRect(160, 188, 40, 8);
  x.fillStyle = '#241208'; x.beginPath(); x.ellipse(162, 158, 5.5, 3.8, 0, 0, Math.PI * 2); x.ellipse(198, 158, 5.5, 3.8, 0, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#6a4228'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(180, 162); x.lineTo(178, 182); x.stroke();
  vignette(x, W, H, 0.66); craquelure(x, W, H, 18);
  return c;
}

function paintPortrait_ChildWithApple() {
  const W = 350, H = 450, c = makeCanvas(W, H), x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#34281a'); bg.addColorStop(1, '#0e0a06');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.fillStyle = '#4a3a22'; x.beginPath(); x.moveTo(175, 250); x.lineTo(312, H); x.lineTo(38, H); x.closePath(); x.fill();
  x.fillStyle = '#5a4628'; x.beginPath(); x.ellipse(175, 300, 108, 72, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#f0e6d4'; x.beginPath(); x.ellipse(175, 258, 96, 22, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#ecc89a'; x.fillRect(160, 214, 30, 28);
  const fl = x.createRadialGradient(168, 168, 8, 175, 182, 70); fl.addColorStop(0, '#f6dcb4'); fl.addColorStop(1, '#c79a6c');
  x.fillStyle = fl; x.beginPath(); x.ellipse(175, 178, 52, 56, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#3a2614'; x.beginPath(); x.ellipse(175, 138, 56, 42, 0, Math.PI, 0); x.fill();
  x.fillStyle = '#2a1808'; x.beginPath(); x.ellipse(156, 178, 6.5, 5, 0, 0, Math.PI * 2); x.ellipse(194, 178, 6.5, 5, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(210,120,90,0.35)'; x.beginPath(); x.ellipse(150, 196, 12, 9, 0, 0, Math.PI * 2); x.ellipse(200, 196, 12, 9, 0, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#9a4838'; x.lineWidth = 2.4; x.beginPath(); x.arc(175, 200, 9, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
  x.fillStyle = '#a52a1e'; x.beginPath(); x.arc(238, 322, 30, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(255,210,170,0.4)'; x.beginPath(); x.arc(228, 312, 9, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#3a2412'; x.lineWidth = 3; x.beginPath(); x.moveTo(238, 294); x.lineTo(240, 284); x.stroke();
  x.fillStyle = '#dcae80'; x.beginPath(); x.ellipse(210, 330, 22, 16, 0.4, 0, Math.PI * 2); x.fill();
  vignette(x, W, H, 0.6); craquelure(x, W, H, 16);
  return c;
}

function paintPortrait_ProfileFlorentine() {
  const W = 350, H = 460, c = makeCanvas(W, H), x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#1e2a30'); bg.addColorStop(1, '#070a0c');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.fillStyle = '#1a1410'; x.beginPath(); x.moveTo(150, 268); x.lineTo(322, H); x.lineTo(40, H); x.closePath(); x.fill();
  x.fillStyle = '#2a2018'; x.beginPath(); x.ellipse(165, 330, 130, 80, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#c9a86a'; x.beginPath(); x.ellipse(150, 270, 70, 18, 0, 0, Math.PI * 2); x.fill();
  const fl = x.createLinearGradient(120, 140, 220, 200); fl.addColorStop(0, '#f0d2a4'); fl.addColorStop(1, '#a87a50');
  x.fillStyle = fl; x.beginPath();
  x.moveTo(212, 118);
  x.quadraticCurveTo(150, 110, 138, 160);
  x.quadraticCurveTo(132, 172, 120, 178);
  x.lineTo(108, 196);
  x.quadraticCurveTo(122, 200, 126, 208);
  x.quadraticCurveTo(116, 216, 128, 226);
  x.quadraticCurveTo(120, 240, 142, 248);
  x.quadraticCurveTo(170, 256, 206, 240);
  x.lineTo(214, 150); x.closePath(); x.fill();
  x.fillStyle = '#2a1c10'; x.beginPath();
  x.moveTo(214, 110); x.quadraticCurveTo(252, 150, 230, 250); x.lineTo(206, 244); x.quadraticCurveTo(228, 160, 200, 116); x.closePath(); x.fill();
  x.fillStyle = '#1a0e06'; x.beginPath(); x.ellipse(158, 168, 6, 4, 0, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#5a3a22'; x.lineWidth = 2; x.beginPath(); x.moveTo(150, 158); x.lineTo(166, 160); x.stroke();
  x.strokeStyle = '#8a4a3a'; x.lineWidth = 2; x.beginPath(); x.moveTo(120, 214); x.lineTo(134, 216); x.stroke();
  vignette(x, W, H, 0.62); craquelure(x, W, H, 18);
  return c;
}

function paintSeascape_StormShip() {
  const W = 460, H = 330, c = makeCanvas(W, H), x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, H * 0.6);
  sky.addColorStop(0, '#2b3138'); sky.addColorStop(0.55, '#454b50'); sky.addColorStop(1, '#6b6f6d');
  x.fillStyle = sky; x.fillRect(0, 0, W, H * 0.6);
  x.fillStyle = 'rgba(30,33,37,0.55)';
  for (let i = 0; i < 5; i++) { x.beginPath(); x.ellipse(40 + i * 95, 60 + (i % 2) * 30, 90, 38, 0, 0, Math.PI * 2); x.fill(); }
  const sea = x.createLinearGradient(0, H * 0.55, 0, H);
  sea.addColorStop(0, '#3f5258'); sea.addColorStop(1, '#1c282b');
  x.fillStyle = sea; x.fillRect(0, H * 0.55, W, H * 0.45);
  x.strokeStyle = 'rgba(220,228,226,0.55)'; x.lineWidth = 2;
  for (let i = 0; i < 16; i++) { const wy = H * 0.6 + i * 8; x.beginPath(); x.moveTo((i * 53) % W, wy); x.quadraticCurveTo(((i * 53) % W) + 26, wy - 6, ((i * 53) % W) + 52, wy); x.stroke(); }
  x.save(); x.translate(300, H * 0.62); x.rotate(-0.08);
  x.fillStyle = '#10161a'; x.beginPath(); x.moveTo(-34, 6); x.quadraticCurveTo(0, 18, 34, 6); x.lineTo(26, -4); x.lineTo(-26, -4); x.closePath(); x.fill();
  x.fillStyle = '#0c1114'; x.fillRect(-2, -40, 4, 36);
  x.fillStyle = 'rgba(190,186,178,0.85)'; x.beginPath(); x.moveTo(2, -38); x.lineTo(22, -10); x.lineTo(2, -10); x.closePath(); x.fill();
  x.restore();
  x.fillStyle = 'rgba(235,240,238,0.8)'; x.beginPath(); x.ellipse(250, H * 0.66, 40, 9, 0, 0, Math.PI * 2); x.fill();
  vignette(x, W, H, 0.55);
  return c;
}

function paintLandscape_DuskPeaks() {
  const W = 460, H = 330, c = makeCanvas(W, H), x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, H * 0.55);
  sky.addColorStop(0, '#2c2b53'); sky.addColorStop(0.45, '#7a4f74'); sky.addColorStop(0.8, '#d98a63'); sky.addColorStop(1, '#f3c184');
  x.fillStyle = sky; x.fillRect(0, 0, W, H * 0.55);
  x.fillStyle = 'rgba(255,238,200,0.9)'; x.beginPath(); x.arc(355, 90, 22, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#5a546b'; x.beginPath(); x.moveTo(0, H * 0.55); x.lineTo(120, 150); x.lineTo(210, H * 0.55); x.closePath(); x.fill();
  x.fillStyle = '#46415a'; x.beginPath(); x.moveTo(150, H * 0.55); x.lineTo(290, 110); x.lineTo(430, H * 0.55); x.closePath(); x.fill();
  x.fillStyle = '#534d66'; x.beginPath(); x.moveTo(330, H * 0.55); x.lineTo(420, 150); x.lineTo(460, H * 0.55); x.closePath(); x.fill();
  x.fillStyle = 'rgba(245,245,250,0.92)';
  x.beginPath(); x.moveTo(120, 150); x.lineTo(100, 178); x.lineTo(138, 176); x.closePath(); x.fill();
  x.beginPath(); x.moveTo(290, 110); x.lineTo(266, 146); x.lineTo(314, 144); x.closePath(); x.fill();
  const lake = x.createLinearGradient(0, H * 0.55, 0, H);
  lake.addColorStop(0, '#caa07a'); lake.addColorStop(0.4, '#6b6e84'); lake.addColorStop(1, '#2c3145');
  x.fillStyle = lake; x.fillRect(0, H * 0.55, W, H * 0.45);
  x.strokeStyle = 'rgba(255,235,200,0.4)'; x.lineWidth = 3;
  for (let i = 0; i < 7; i++) { const ly = H * 0.6 + i * 14; x.beginPath(); x.moveTo(60, ly); x.lineTo(300, ly); x.stroke(); }
  vignette(x, W, H, 0.55);
  return c;
}

function paintLandscape_AutumnPath() {
  const W = 450, H = 330, c = makeCanvas(W, H), x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, H * 0.5);
  sky.addColorStop(0, '#cbd3c2'); sky.addColorStop(1, '#f1e6c4');
  x.fillStyle = sky; x.fillRect(0, 0, W, H);
  const ground = x.createLinearGradient(0, H * 0.45, 0, H);
  ground.addColorStop(0, '#8a6a32'); ground.addColorStop(1, '#4a3618');
  x.fillStyle = ground; x.fillRect(0, H * 0.45, W, H * 0.55);
  x.fillStyle = '#cdb27a';
  x.beginPath(); x.moveTo(W / 2 - 14, H * 0.46); x.lineTo(W / 2 + 14, H * 0.46); x.lineTo(W / 2 + 90, H); x.lineTo(W / 2 - 90, H); x.closePath(); x.fill();
  const cols = ['#d98c2b', '#e6a83a', '#c46a22', '#b8902f', '#d8732a'];
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? 1 : -1, d = i * 0.5;
    const tx = W / 2 + side * (40 + i * 17), ty = H * 0.5 - i * 4;
    const sc = 1 - d * 0.09;
    x.fillStyle = '#5a4326'; x.fillRect(tx - 5 * sc, ty, 10 * sc, H - ty);
    x.fillStyle = cols[i % cols.length];
    x.beginPath(); x.ellipse(tx, ty - 30 * sc, 38 * sc, 50 * sc, 0, 0, Math.PI * 2); x.fill();
  }
  x.fillStyle = 'rgba(220,170,90,0.5)';
  for (let i = 0; i < 22; i++) { x.beginPath(); x.ellipse(40 + Math.random() * (W - 80), H * 0.55 + Math.random() * H * 0.4, 4, 2, Math.random(), 0, Math.PI * 2); x.fill(); }
  vignette(x, W, H, 0.5);
  return c;
}

function paintLandscape_MoonLake() {
  const W = 450, H = 330, c = makeCanvas(W, H), x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, H * 0.52);
  sky.addColorStop(0, '#0a1322'); sky.addColorStop(0.6, '#16273f'); sky.addColorStop(1, '#33465e');
  x.fillStyle = sky; x.fillRect(0, 0, W, H * 0.52);
  const glow = x.createRadialGradient(W / 2, 95, 8, W / 2, 95, 80);
  glow.addColorStop(0, '#f6f3e2'); glow.addColorStop(0.25, 'rgba(240,238,215,0.6)'); glow.addColorStop(1, 'rgba(240,238,215,0)');
  x.fillStyle = glow; x.beginPath(); x.arc(W / 2, 95, 80, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#f8f5e6'; x.beginPath(); x.arc(W / 2, 95, 30, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(190,190,170,0.35)'; x.beginPath(); x.arc(W / 2 + 9, 88, 7, 0, Math.PI * 2); x.arc(W / 2 - 8, 102, 5, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#0c1420';
  x.beginPath(); x.moveTo(0, H * 0.52); x.lineTo(80, H * 0.46); x.lineTo(170, H * 0.52); x.lineTo(290, H * 0.45); x.lineTo(380, H * 0.52); x.lineTo(W, H * 0.49); x.lineTo(W, H * 0.55); x.lineTo(0, H * 0.55); x.closePath(); x.fill();
  const lake = x.createLinearGradient(0, H * 0.53, 0, H);
  lake.addColorStop(0, '#1a2c43'); lake.addColorStop(1, '#070d16');
  x.fillStyle = lake; x.fillRect(0, H * 0.53, W, H * 0.47);
  for (let i = 0; i < 11; i++) {
    const ry = H * 0.56 + i * 12, w = 26 - i * 1.6;
    x.fillStyle = `rgba(246,243,226,${0.6 - i * 0.045})`;
    x.fillRect(W / 2 - w / 2, ry, w, 4);
  }
  vignette(x, W, H, 0.6);
  return c;
}

function paintStilllife_WiltingRoses() {
  const W = 340, H = 430, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#0a0807'; x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(150, 200, 10, 175, 230, 230);
  g.addColorStop(0, '#5a4632'); g.addColorStop(0.55, '#241a12'); g.addColorStop(1, 'rgba(10,8,7,0)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = '#1d140c'; x.beginPath(); x.moveTo(40, 360); x.lineTo(300, 360); x.lineTo(300, 430); x.lineTo(40, 430); x.fill();
  x.fillStyle = '#0d0805'; x.beginPath(); x.moveTo(120, 300); x.quadraticCurveTo(110, 360, 140, 362); x.lineTo(205, 362); x.quadraticCurveTo(232, 360, 222, 300); x.fill();
  x.strokeStyle = '#3a4a26'; x.lineWidth = 3; x.lineCap = 'round';
  for (let i = 0; i < 5; i++) { const sx = 150 + i * 12; x.beginPath(); x.moveTo(sx, 300); x.quadraticCurveTo(sx - 14 + i * 6, 235, 130 + i * 22, 150 + (i % 3) * 28); x.stroke(); }
  const rose = (cx, cy, r, hue) => { const rg = x.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 1, cx, cy, r); rg.addColorStop(0, hue[0]); rg.addColorStop(1, hue[1]); x.fillStyle = rg; x.beginPath(); x.ellipse(cx, cy, r, r * 0.92, 0.3, 0, Math.PI * 2); x.fill(); x.strokeStyle = 'rgba(20,10,12,0.6)'; x.lineWidth = 1.4; x.beginPath(); x.arc(cx, cy, r * 0.55, 0, Math.PI * 1.6); x.arc(cx, cy, r * 0.28, 0, Math.PI * 1.4); x.stroke(); };
  rose(130, 150, 30, ['#7a1f24', '#3a0d12']); rose(196, 132, 26, ['#9c4046', '#4a161a']); rose(166, 188, 22, ['#5e1418', '#2c090c']);
  x.fillStyle = 'rgba(90,40,40,0.7)'; x.beginPath(); x.ellipse(112, 220, 9, 5, 0.8, 0, Math.PI * 2); x.ellipse(205, 210, 8, 4, -0.5, 0, Math.PI * 2); x.ellipse(160, 250, 7, 4, 0.2, 0, Math.PI * 2); x.fill();
  craquelure(x, W, H, 14);
  vignette(x, W, H, 0.72);
  return c;
}

function paintStilllife_MementoMori() {
  const W = 370, H = 410, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#070605'; x.fillRect(0, 0, W, H);
  const fl = x.createRadialGradient(115, 150, 4, 150, 210, 260);
  fl.addColorStop(0, '#d9a24e'); fl.addColorStop(0.4, '#5c3d18'); fl.addColorStop(1, 'rgba(7,6,5,0)');
  x.fillStyle = fl; x.fillRect(0, 0, W, H);
  x.fillStyle = '#1a120a'; x.fillRect(0, 330, W, 80);
  x.fillStyle = '#cdb48a'; x.beginPath(); x.moveTo(90, 290); x.lineTo(250, 280); x.lineTo(260, 330); x.lineTo(80, 332); x.fill();
  x.fillStyle = '#a88a5c'; x.beginPath(); x.moveTo(150, 282); x.quadraticCurveTo(252, 270, 250, 282); x.lineTo(160, 290); x.fill();
  for (let i = 0; i < 9; i++) { x.strokeStyle = 'rgba(60,40,20,0.4)'; x.lineWidth = 1; x.beginPath(); x.moveTo(96 + i * 17, 292); x.lineTo(94 + i * 17, 328); x.stroke(); }
  x.fillStyle = '#e9dcc0'; x.beginPath(); x.ellipse(118, 188, 30, 30, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#d8c7a6'; x.fillRect(94, 200, 48, 22);
  x.fillStyle = '#1a120c'; x.beginPath(); x.ellipse(108, 188, 7, 9, 0, 0, Math.PI * 2); x.ellipse(130, 188, 7, 9, 0, 0, Math.PI * 2); x.fill();
  x.fillRect(112, 206, 4, 9); x.fillRect(122, 206, 4, 9);
  x.strokeStyle = '#2b1d10'; x.lineWidth = 8; x.lineCap = 'round'; x.beginPath(); x.moveTo(110, 70); x.lineTo(110, 150); x.stroke();
  const fg = x.createRadialGradient(110, 56, 1, 110, 56, 22); fg.addColorStop(0, '#fff3cf'); fg.addColorStop(0.5, '#f0a52e'); fg.addColorStop(1, 'rgba(120,50,10,0)');
  x.fillStyle = fg; x.beginPath(); x.ellipse(110, 54, 11, 22, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#6b3318'; x.fillRect(214, 230, 56, 14); x.fillRect(214, 312, 56, 14);
  x.fillStyle = 'rgba(120,150,170,0.35)'; x.beginPath(); x.moveTo(220, 244); x.lineTo(264, 244); x.lineTo(244, 280); x.fill(); x.beginPath(); x.moveTo(244, 280); x.lineTo(222, 312); x.lineTo(262, 312); x.fill();
  x.fillStyle = '#caa45f'; x.beginPath(); x.moveTo(232, 282); x.lineTo(256, 282); x.lineTo(252, 308); x.lineTo(236, 308); x.fill();
  craquelure(x, W, H, 15);
  vignette(x, W, H, 0.76);
  return c;
}

function paintStilllife_DrapedWindow() {
  const W = 330, H = 430, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#050607'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#0d0f12'; x.fillRect(108, 40, 114, 360);
  const sl = x.createLinearGradient(150, 0, 180, 0);
  sl.addColorStop(0, 'rgba(5,6,7,0)'); sl.addColorStop(0.5, '#5b6470'); sl.addColorStop(1, 'rgba(5,6,7,0)');
  x.fillStyle = sl; x.fillRect(150, 50, 30, 340);
  const moon = x.createRadialGradient(165, 150, 2, 165, 150, 40);
  moon.addColorStop(0, '#aeb6bf'); moon.addColorStop(0.5, '#3c434c'); moon.addColorStop(1, 'rgba(5,6,7,0)');
  x.fillStyle = moon; x.beginPath(); x.ellipse(165, 150, 26, 30, 0, 0, Math.PI * 2); x.fill();
  const curtain = (x0, dir) => { const cg = x.createLinearGradient(x0, 0, x0 + dir * 90, 0); cg.addColorStop(0, '#2a0d10'); cg.addColorStop(0.5, '#601a1f'); cg.addColorStop(1, '#180608'); for (let i = 0; i < 5; i++) { x.fillStyle = cg; x.beginPath(); x.moveTo(x0 + dir * i * 22, 20); x.quadraticCurveTo(x0 + dir * (i * 22 + 14), 220, x0 + dir * (i * 22 + 4), 410); x.lineTo(x0 + dir * (i * 22 + 26), 410); x.quadraticCurveTo(x0 + dir * (i * 22 + 32), 200, x0 + dir * (i * 22 + 22), 20); x.fill(); x.strokeStyle = 'rgba(10,3,4,0.6)'; x.lineWidth = 2; x.beginPath(); x.moveTo(x0 + dir * (i * 22 + 12), 30); x.quadraticCurveTo(x0 + dir * (i * 22 + 20), 230, x0 + dir * (i * 22 + 10), 405); x.stroke(); } };
  curtain(108, -1); curtain(222, 1);
  x.fillStyle = '#3a0f13'; x.beginPath(); x.moveTo(0, 14); x.quadraticCurveTo(165, 64, 330, 14); x.lineTo(330, 0); x.lineTo(0, 0); x.fill();
  x.fillStyle = '#100608'; x.beginPath(); x.moveTo(108, 384); x.quadraticCurveTo(165, 408, 222, 384); x.lineTo(222, 410); x.lineTo(108, 410); x.fill();
  craquelure(x, W, H, 13);
  vignette(x, W, H, 0.78);
  return c;
}

function paintFace_ScreamSmear() {
  const W = 320, H = 460, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#070806'; x.fillRect(0, 0, W, H);
  const f = x.createRadialGradient(160, 230, 16, 160, 250, 210);
  f.addColorStop(0, '#c7c8a6'); f.addColorStop(0.55, '#7e8260'); f.addColorStop(1, 'rgba(7,8,6,0)');
  x.fillStyle = f; x.beginPath(); x.ellipse(160, 240, 70, 200, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(40,46,30,0.5)';
  for (let i = 0; i < 7; i++) { x.beginPath(); x.moveTo(110 + i * 16, 70); x.quadraticCurveTo(150 + i * 4, 250, 120 + i * 18, H); x.lineTo(132 + i * 18, H); x.quadraticCurveTo(160 + i * 4, 250, 122 + i * 16, 70); x.fill(); }
  x.fillStyle = '#0a0b07'; x.beginPath(); x.ellipse(138, 200, 11, 30, -0.1, 0, Math.PI * 2); x.ellipse(186, 200, 11, 30, 0.1, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#cfd0ad'; x.beginPath(); x.ellipse(138, 188, 4, 6, 0, 0, Math.PI * 2); x.ellipse(186, 188, 4, 6, 0, 0, Math.PI * 2); x.fill();
  const m = x.createRadialGradient(162, 330, 4, 162, 350, 70);
  m.addColorStop(0, '#000'); m.addColorStop(0.7, '#1a0606'); m.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = m; x.beginPath(); x.ellipse(162, 345, 30, 95, 0, 0, Math.PI * 2); x.fill();
  x.strokeStyle = 'rgba(150,150,120,0.4)'; x.lineWidth = 2;
  x.beginPath(); x.moveTo(108, 165); x.quadraticCurveTo(138, 150, 166, 165); x.moveTo(176, 165); x.quadraticCurveTo(204, 150, 222, 168); x.stroke();
  vignette(x, W, H, 0.82);
  return c;
}

function paintFace_TooManyEyes() {
  const W = 360, H = 430, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#080805'; x.fillRect(0, 0, W, H);
  const f = x.createRadialGradient(180, 200, 20, 180, 215, 165);
  f.addColorStop(0, '#b6b88e'); f.addColorStop(0.6, '#73765a'); f.addColorStop(1, 'rgba(8,8,5,0)');
  x.fillStyle = f; x.beginPath(); x.ellipse(180, 210, 110, 150, 0, 0, Math.PI * 2); x.fill();
  function eye(ex, ey, s, open) {
    x.fillStyle = '#cfd0ad'; x.beginPath(); x.ellipse(ex, ey, 15 * s, (open ? 9 : 3) * s, 0, 0, Math.PI * 2); x.fill();
    if (open) { x.fillStyle = '#2a3018'; x.beginPath(); x.arc(ex, ey, 6 * s, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#000'; x.beginPath(); x.arc(ex, ey, 3 * s, 0, Math.PI * 2); x.fill(); }
    x.strokeStyle = 'rgba(30,30,18,0.6)'; x.lineWidth = 1.5; x.beginPath(); x.ellipse(ex, ey, 15 * s, 9 * s, 0, 0, Math.PI * 2); x.stroke();
  }
  eye(146, 190, 1.2, true); eye(214, 190, 1.2, true);
  const ex = [120, 240, 150, 215, 110, 250, 180, 135, 228, 165, 200, 90, 270];
  const ey = [120, 125, 270, 275, 200, 205, 320, 150, 152, 110, 240, 250, 240];
  for (let i = 0; i < ex.length; i++) eye(ex[i], ey[i], 0.55 + (i % 3) * 0.15, i % 4 !== 0);
  x.strokeStyle = 'rgba(20,20,12,0.7)'; x.lineWidth = 3; x.beginPath(); x.moveTo(160, 300); x.quadraticCurveTo(180, 306, 200, 300); x.stroke();
  vignette(x, W, H, 0.8);
  return c;
}

function paintFace_ReachingHand() {
  const W = 380, H = 440, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#060606'; x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(200, 250, 10, 200, 260, 240);
  g.addColorStop(0, '#1a1c16'); g.addColorStop(1, 'rgba(6,6,6,0)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.save(); x.translate(190, 300); x.rotate(-0.2);
  const palm = x.createRadialGradient(0, -10, 8, 0, 10, 95);
  palm.addColorStop(0, '#d4d3b8'); palm.addColorStop(0.6, '#8f9072'); palm.addColorStop(1, '#2c2d22');
  x.fillStyle = palm; x.beginPath(); x.ellipse(0, 0, 50, 64, 0, 0, Math.PI * 2); x.fill();
  function finger(fx, fy, len, ang, wdt) {
    x.save(); x.translate(fx, fy); x.rotate(ang);
    const fg = x.createLinearGradient(0, 0, 0, -len);
    fg.addColorStop(0, '#b8b89c'); fg.addColorStop(0.7, '#9a9a7e'); fg.addColorStop(1, '#d8d8be');
    x.fillStyle = fg; x.beginPath(); x.moveTo(-wdt, 0); x.lineTo(-wdt + 1, -len); x.quadraticCurveTo(0, -len - wdt, wdt - 1, -len); x.lineTo(wdt, 0); x.closePath(); x.fill();
    x.strokeStyle = 'rgba(20,20,12,0.5)'; x.lineWidth = 1; x.beginPath(); x.moveTo(-wdt + 2, -len * 0.45); x.lineTo(wdt - 2, -len * 0.45); x.stroke();
    x.restore();
  }
  finger(-38, -28, 78, -0.55, 9); finger(-16, -52, 96, -0.18, 9); finger(8, -54, 100, 0.05, 9); finger(30, -46, 84, 0.3, 8);
  finger(-46, 6, 56, -1.25, 10);
  x.restore();
  vignette(x, W, H, 0.84);
  return c;
}

function paintFigure_PaleDress() {
  const W = 310, H = 450, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#070807'; x.fillRect(0, 0, W, H);
  const fl = x.createRadialGradient(155, 220, 30, 155, 240, 260);
  fl.addColorStop(0, '#23261d'); fl.addColorStop(1, 'rgba(7,8,7,0)');
  x.fillStyle = fl; x.fillRect(0, 0, W, H);
  const dress = x.createLinearGradient(0, 180, 0, H);
  dress.addColorStop(0, '#c9cbb0'); dress.addColorStop(0.5, '#9a9c82'); dress.addColorStop(1, '#43442f');
  x.fillStyle = dress; x.beginPath(); x.moveTo(155, 175); x.lineTo(120, 230); x.lineTo(70, H); x.lineTo(240, H); x.lineTo(190, 230); x.closePath(); x.fill();
  x.strokeStyle = 'rgba(40,42,28,0.45)'; x.lineWidth = 2;
  for (let i = 0; i < 5; i++) { x.beginPath(); x.moveTo(100 + i * 28, 250); x.lineTo(82 + i * 30, H); x.stroke(); }
  x.fillStyle = '#b9bb9e'; x.fillRect(140, 150, 12, 40); x.fillRect(96, 200, 11, 34); x.fillRect(204, 200, 11, 34);
  const head = x.createRadialGradient(150, 110, 6, 150, 115, 50);
  head.addColorStop(0, '#c2c4a8'); head.addColorStop(0.7, '#82846a'); head.addColorStop(1, '#3a3b28');
  x.fillStyle = head; x.beginPath(); x.ellipse(150, 115, 38, 48, 0, 0, Math.PI * 2); x.fill();
  const hollow = x.createRadialGradient(150, 118, 2, 150, 118, 30);
  hollow.addColorStop(0, '#000'); hollow.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = hollow; x.beginPath(); x.ellipse(150, 120, 24, 34, 0, 0, Math.PI * 2); x.fill();
  vignette(x, W, H, 0.83);
  return c;
}

function paintPlace_EmptyChair() {
  const W = 340, H = 430, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#050608'; x.fillRect(0, 0, W, H);
  const sp = x.createRadialGradient(170, 250, 10, 170, 250, 200);
  sp.addColorStop(0, 'rgba(150,165,180,0.55)'); sp.addColorStop(0.45, 'rgba(60,70,82,0.22)'); sp.addColorStop(1, 'rgba(5,6,8,0)');
  x.fillStyle = sp; x.beginPath(); x.ellipse(170, 300, 120, 150, 0, 0, Math.PI * 2); x.fill();
  const fl = x.createLinearGradient(0, 320, 0, 360);
  fl.addColorStop(0, 'rgba(90,100,112,0.28)'); fl.addColorStop(1, 'rgba(5,6,8,0)');
  x.fillStyle = fl; x.beginPath(); x.ellipse(170, 345, 95, 22, 0, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#6b563c'; x.lineWidth = 7; x.lineCap = 'round';
  x.beginPath(); x.moveTo(128, 345); x.lineTo(132, 245); x.moveTo(212, 345); x.lineTo(208, 245); x.stroke();
  x.strokeStyle = '#7c6444'; x.lineWidth = 8;
  x.beginPath(); x.moveTo(126, 252); x.lineTo(214, 248); x.stroke();
  x.lineWidth = 6; x.strokeStyle = '#6b563c';
  x.beginPath(); x.moveTo(132, 245); x.lineTo(128, 150); x.moveTo(208, 245); x.lineTo(212, 150); x.stroke();
  x.lineWidth = 5;
  for (let i = 0; i < 4; i++) { const yy = 165 + i * 22; x.beginPath(); x.moveTo(130, yy); x.lineTo(210, yy - 2); x.stroke(); }
  x.strokeStyle = 'rgba(20,24,28,0.7)'; x.lineWidth = 9; x.lineCap = 'round';
  x.beginPath(); x.moveTo(132, 345); x.lineTo(120, 405); x.moveTo(208, 345); x.lineTo(222, 405); x.stroke();
  vignette(x, W, H, 0.84);
  return c;
}

function paintPlace_WeepingWall() {
  const W = 330, H = 430, c = makeCanvas(W, H), x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#3a3530'); bg.addColorStop(0.5, '#2b2723'); bg.addColorStop(1, '#1a1714');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.globalAlpha = 0.35; x.fillStyle = '#211d19';
  for (let i = 0; i < 50; i++) { const px = Math.random() * W, py = Math.random() * H; x.fillRect(px, py, 2 + Math.random() * 3, 2); }
  x.globalAlpha = 1;
  x.strokeStyle = 'rgba(12,10,8,0.85)'; x.lineWidth = 3; x.lineCap = 'round';
  x.beginPath(); x.moveTo(150, 60); x.lineTo(165, 140); x.lineTo(140, 210); x.lineTo(175, 300);
  x.moveTo(165, 140); x.lineTo(220, 175); x.moveTo(140, 210); x.lineTo(95, 250); x.stroke();
  const streaks = [[150, 70], [165, 145], [140, 215], [205, 175], [105, 250], [178, 300]];
  for (const s of streaks) {
    const g = x.createLinearGradient(s[0], s[1], s[0], H);
    g.addColorStop(0, 'rgba(95,8,10,0.95)'); g.addColorStop(0.4, 'rgba(70,5,8,0.8)'); g.addColorStop(1, 'rgba(35,2,4,0.15)');
    x.fillStyle = g; const wdt = 4 + Math.random() * 5; const len = 90 + Math.random() * 150;
    x.beginPath(); x.moveTo(s[0] - wdt, s[1]);
    x.bezierCurveTo(s[0] - wdt - 6, s[1] + len * 0.5, s[0] + wdt + 4, s[1] + len * 0.7, s[0] + wdt * 0.4, s[1] + len);
    x.lineTo(s[0] - wdt * 0.4, s[1] + len);
    x.bezierCurveTo(s[0] - wdt - 2, s[1] + len * 0.6, s[0] - wdt - 4, s[1] + len * 0.4, s[0] - wdt, s[1]);
    x.fill();
    x.fillStyle = 'rgba(40,2,3,0.9)'; x.beginPath(); x.ellipse(s[0], s[1] + len, wdt + 2, wdt + 5, 0, 0, Math.PI * 2); x.fill();
  }
  vignette(x, W, H, 0.8);
  return c;
}

function paintPlace_RitualCircle() {
  const W = 430, H = 350, c = makeCanvas(W, H), x = c.getContext('2d');
  const fl = x.createLinearGradient(0, 0, 0, H);
  fl.addColorStop(0, '#171411'); fl.addColorStop(1, '#0a0908');
  x.fillStyle = fl; x.fillRect(0, 0, W, H);
  const cx = 215, cy = 195;
  x.save(); x.translate(cx, cy); x.scale(1, 0.5);
  x.strokeStyle = 'rgba(225,220,210,0.45)'; x.lineWidth = 2;
  x.beginPath(); x.arc(0, 0, 110, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 1.4; x.globalAlpha = 0.7;
  x.beginPath();
  for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * (Math.PI * 4 / 5); const px = Math.cos(a) * 100, py = Math.sin(a) * 100; if (i === 0) x.moveTo(px, py); else x.lineTo(px, py); }
  x.closePath(); x.stroke(); x.globalAlpha = 1; x.restore();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + i * (Math.PI * 2 / 5);
    const px = cx + Math.cos(a) * 130, py = cy + Math.sin(a) * 65;
    const gl = x.createRadialGradient(px, py - 26, 2, px, py - 26, 46);
    gl.addColorStop(0, 'rgba(255,196,96,0.85)'); gl.addColorStop(0.5, 'rgba(150,80,20,0.3)'); gl.addColorStop(1, 'rgba(10,9,8,0)');
    x.fillStyle = gl; x.beginPath(); x.arc(px, py - 26, 46, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#d8cfbe'; x.fillRect(px - 4, py - 22, 8, 24);
    x.fillStyle = '#5a3318'; x.fillRect(px - 1, py - 28, 2, 6);
    x.fillStyle = '#ffd27a'; x.beginPath(); x.ellipse(px, py - 31, 3, 7, 0, 0, Math.PI * 2); x.fill();
  }
  vignette(x, W, H, 0.82);
  return c;
}

function paintPlace_WarpingCorridor() {
  const W = 330, H = 420, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#0c0d10'; x.fillRect(0, 0, W, H);
  const vx = 168, vy = 205;
  const halo = x.createRadialGradient(vx, vy, 4, vx, vy, 120);
  halo.addColorStop(0, 'rgba(120,130,140,0.55)'); halo.addColorStop(1, 'rgba(12,13,16,0)');
  x.fillStyle = halo; x.beginPath(); x.arc(vx, vy, 120, 0, Math.PI * 2); x.fill();
  const corners = [[0, 0], [W, 0], [W, H], [0, H]];
  x.strokeStyle = 'rgba(70,76,86,0.5)'; x.lineWidth = 1.5;
  for (const cn of corners) { x.beginPath(); x.moveTo(cn[0], cn[1]); x.lineTo(vx, vy); x.stroke(); }
  for (let d = 0; d < 7; d++) {
    const t = Math.pow(0.62, d);
    const warp = Math.sin(d * 1.3) * 26 * t;
    const lcx = vx + warp, lcy = vy + Math.sin(d * 0.9) * 14 * t;
    const hw = vx * t, hh = vy * t * 1.05;
    const sh = 1 - d * 0.1;
    x.strokeStyle = `rgba(${90 * sh | 0},${96 * sh | 0},${108 * sh | 0},0.85)`;
    x.lineWidth = 1.5 + t * 2;
    x.strokeRect(lcx - hw, lcy - hh, hw * 2, hh * 2);
    const dw = hw * 0.34, dh = hh * 0.72;
    const side = d % 2 === 0 ? -1 : 1;
    const dxp = lcx + side * hw * 0.62;
    const dg = x.createLinearGradient(0, lcy - dh, 0, lcy + dh);
    dg.addColorStop(0, `rgba(${30 * sh | 0},${28 * sh | 0},${34 * sh | 0},0.95)`); dg.addColorStop(1, 'rgba(2,2,4,0.95)');
    x.fillStyle = dg; x.fillRect(dxp - dw / 2, lcy - dh, dw, dh * 1.6);
  }
  x.fillStyle = 'rgba(150,160,170,0.5)'; x.beginPath(); x.arc(vx, vy, 9, 0, Math.PI * 2); x.fill();
  vignette(x, W, H, 0.85);
  return c;
}

function paintAbstract_EmberField() {
  const W = 330, H = 430, c = makeCanvas(W, H), x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#3a1a10'); bg.addColorStop(1, '#1c0c08');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const bands = [
    { y: 40, hh: 150, top: '#b8431f', bot: '#7a2510' },
    { y: 200, hh: 110, top: '#e08a2a', bot: '#a85416' },
    { y: 320, hh: 80, top: '#caa24a', bot: '#8a6526' }
  ];
  for (const b of bands) {
    const g = x.createLinearGradient(0, b.y, 0, b.y + b.hh);
    g.addColorStop(0, b.top); g.addColorStop(1, b.bot);
    x.globalAlpha = 0.9; x.fillStyle = g;
    x.fillRect(30, b.y, W - 60, b.hh); x.globalAlpha = 1;
  }
  for (let k = 0; k < 60; k++) {
    x.globalAlpha = 0.04 + Math.random() * 0.05;
    x.fillStyle = Math.random() < 0.5 ? '#000' : '#ffd9a0';
    const yy = 40 + Math.random() * 360;
    x.fillRect(30 + Math.random() * (W - 60), yy, 40 + Math.random() * 60, 3);
  }
  x.globalAlpha = 1;
  vignette(x, W, H, 0.6);
  return c;
}

function paintAbstract_FracturedVessel() {
  const W = 350, H = 420, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#272219'; x.fillRect(0, 0, W, H);
  const planes = [
    { p: [[60, 120], [180, 80], [210, 260], [90, 300]], col: '#8a7a5c' },
    { p: [[170, 90], [290, 140], [250, 300], [200, 250]], col: '#a89878' },
    { p: [[90, 290], [220, 250], [250, 360], [120, 380]], col: '#6b5d44' },
    { p: [[150, 150], [240, 170], [220, 290], [150, 270]], col: '#c4b48e' },
    { p: [[110, 170], [175, 140], [185, 240], [120, 250]], col: '#5a4f3a' }
  ];
  for (const pl of planes) {
    x.globalAlpha = 0.88; x.fillStyle = pl.col;
    x.beginPath(); x.moveTo(pl.p[0][0], pl.p[0][1]);
    for (let i = 1; i < pl.p.length; i++) x.lineTo(pl.p[i][0], pl.p[i][1]);
    x.closePath(); x.fill();
    x.globalAlpha = 0.4; x.strokeStyle = '#1a160f'; x.lineWidth = 1.5; x.stroke();
  }
  x.globalAlpha = 0.5; x.strokeStyle = '#d8c89e'; x.lineWidth = 1;
  x.beginPath(); x.moveTo(150, 90); x.lineTo(180, 360);
  x.moveTo(80, 200); x.lineTo(270, 230); x.stroke();
  x.globalAlpha = 1;
  vignette(x, W, H, 0.62);
  return c;
}

function paintAbstract_PupilSpiral() {
  const W = 380, H = 400, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#050507'; x.fillRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2;
  for (let r = 250; r > 4; r -= 9) {
    x.globalAlpha = 0.95;
    x.fillStyle = (Math.round(r / 9) % 2 === 0) ? '#e6e2da' : '#0a0a0c';
    x.beginPath(); x.ellipse(cx, cy, r, r * 0.92, 0, 0, Math.PI * 2); x.fill();
  }
  x.globalAlpha = 1;
  const g = x.createRadialGradient(cx, cy, 2, cx, cy, 46);
  g.addColorStop(0, '#000'); g.addColorStop(0.7, '#1a0405'); g.addColorStop(1, 'rgba(40,5,8,0)');
  x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy, 46, 44, 0, 0, Math.PI * 2); x.fill();
  x.globalAlpha = 0.5; x.fillStyle = '#fff';
  x.beginPath(); x.ellipse(cx - 12, cy - 12, 6, 6, 0, 0, Math.PI * 2); x.fill();
  x.globalAlpha = 0.18; x.strokeStyle = '#000'; x.lineWidth = 2;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 16) {
    x.beginPath(); x.moveTo(cx, cy);
    x.lineTo(cx + Math.cos(a) * 250, cy + Math.sin(a) * 240); x.stroke();
  }
  x.globalAlpha = 1;
  vignette(x, W, H, 0.8);
  return c;
}

function paintAbstract_RedGash() {
  const W = 370, H = 410, c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#0c0b0c'; x.fillRect(0, 0, W, H);
  const cols = ['#1c1c20', '#2a2226', '#14181c', '#322a2e', '#0f0f12'];
  for (let k = 0; k < 70; k++) {
    x.save();
    x.translate(Math.random() * W, Math.random() * H);
    x.rotate((Math.random() - 0.5) * 2.4);
    x.globalAlpha = 0.1 + Math.random() * 0.22;
    x.fillStyle = cols[k % cols.length];
    const len = 40 + Math.random() * 120, th = 6 + Math.random() * 22;
    x.beginPath(); x.moveTo(0, 0);
    x.quadraticCurveTo(len * 0.5, (Math.random() - 0.5) * 30, len, 0);
    x.lineTo(len, th); x.quadraticCurveTo(len * 0.5, th + (Math.random() - 0.5) * 30, 0, th);
    x.closePath(); x.fill();
    x.restore();
  }
  x.save();
  x.translate(W / 2, H / 2); x.rotate(-0.9);
  for (let s = 0; s < 5; s++) {
    x.globalAlpha = 0.35 + s * 0.12;
    const g = x.createLinearGradient(-150, 0, 150, 0);
    g.addColorStop(0, 'rgba(120,0,0,0)'); g.addColorStop(0.5, '#d4000a'); g.addColorStop(1, 'rgba(90,0,0,0)');
    x.fillStyle = g;
    x.beginPath(); x.moveTo(-150, -4 + s);
    x.quadraticCurveTo(0, -16 + s * 2, 150, 2 + s);
    x.quadraticCurveTo(0, 14 + s * 2, -150, 6 + s);
    x.closePath(); x.fill();
  }
  x.restore(); x.globalAlpha = 1;
  vignette(x, W, H, 0.78);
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
  // --- More variety: original procedural painters (workflow-authored) ---
  { title: 'Lady of the Ochre Hall', creepy: false, w: 0.84, h: 1.1, paint: paintPortrait_Noblewoman },
  { title: 'Gentleman in the Pale Ruff', creepy: false, w: 0.84, h: 1.1, paint: paintPortrait_BaroqueGentleman },
  { title: 'Child Holding an Apple', creepy: false, w: 0.84, h: 1.08, paint: paintPortrait_ChildWithApple },
  { title: 'Profile of a Stern Patron', creepy: false, w: 0.84, h: 1.1, paint: paintPortrait_ProfileFlorentine },
  { title: 'Tempest off the Black Cape', creepy: false, w: 1.42, h: 1, paint: paintSeascape_StormShip },
  { title: 'Lake Below the Dusk Peaks', creepy: false, w: 1.4, h: 1, paint: paintLandscape_DuskPeaks },
  { title: 'The Gold Wood Path', creepy: false, w: 1.38, h: 1, paint: paintLandscape_AutumnPath },
  { title: 'Moon Over Still Water', creepy: false, w: 1.36, h: 1, paint: paintLandscape_MoonLake },
  { title: 'Roses, Past Bloom', creepy: false, w: 0.86, h: 1.08, paint: paintStilllife_WiltingRoses },
  { title: 'Memento Mori', creepy: false, w: 0.94, h: 1.04, paint: paintStilllife_MementoMori },
  { title: 'The Draped Window', creepy: true, w: 0.82, h: 1.06, paint: paintStilllife_DrapedWindow },
  { title: 'The Long Scream', creepy: true, w: 0.82, h: 1.12, paint: paintFace_ScreamSmear },
  { title: 'The Waking Skin', creepy: true, w: 0.9, h: 1.06, paint: paintFace_TooManyEyes },
  { title: 'It Reaches', creepy: true, w: 0.86, h: 1, paint: paintFace_ReachingHand },
  { title: 'She Has No Face', creepy: true, w: 0.78, h: 1.1, paint: paintFigure_PaleDress },
  { title: 'The Seat Left For You', creepy: true, w: 0.86, h: 1.08, paint: paintPlace_EmptyChair },
  { title: 'It Wept Where No One Watched', creepy: true, w: 0.82, h: 1.06, paint: paintPlace_WeepingWall },
  { title: 'Candles For Something Unnamed', creepy: true, w: 1.04, h: 0.86, paint: paintPlace_RitualCircle },
  { title: 'The Hall That Will Not End', creepy: true, w: 0.82, h: 1.04, paint: paintPlace_WarpingCorridor },
  { title: 'Slow Ember', creepy: false, w: 0.82, h: 1.08, paint: paintAbstract_EmberField },
  { title: 'Vessel, Divided', creepy: false, w: 0.86, h: 1.04, paint: paintAbstract_FracturedVessel },
  { title: 'It Sees in Rings', creepy: true, w: 0.92, h: 0.96, paint: paintAbstract_PupilSpiral },
  { title: 'The Cut', creepy: true, w: 0.9, h: 1, paint: paintAbstract_RedGash },
  // Classic procedural fallbacks (defined above; now in rotation for more variety)
  { title: 'Seated Nobleman',  creepy: false, w: 0.86, h: 1.1,  paint: paintPortrait },
  { title: 'Hills at Low Sun', creepy: false, w: 1.35, h: 1.0,  paint: paintLandscape },
  { title: 'Skull and Brass',  creepy: false, w: 1.13, h: 0.95, paint: paintStillLife },
];
