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

// The painting catalogue — 40 personal friend / meme photos (public/art/paintings/).
// Each frame hangs at eye level with its width set to the photo's pixel aspect
// (height normalised to ~1.1 m, very wide shots capped) so nothing stretches.
// decorations.js hangs many per stage, spread widely across the maze.
export const PAINTINGS = [
  { title: 'Photo 01', w: 0.82, h: 1.1, url: '/art/paintings/p001.jpg' },
  { title: 'Photo 02', w: 0.82, h: 1.1, url: '/art/paintings/p002.jpg' },
  { title: 'Photo 03', w: 1.12, h: 1.1, url: '/art/paintings/p003.jpg' },
  { title: 'Photo 04', w: 0.82, h: 1.1, url: '/art/paintings/p004.jpg' },
  { title: 'Photo 05', w: 0.62, h: 1.1, url: '/art/paintings/p005.jpg' },
  { title: 'Photo 06', w: 0.78, h: 1.1, url: '/art/paintings/p006.jpg' },
  { title: 'Photo 07', w: 0.99, h: 1.1, url: '/art/paintings/p007.jpg' },
  { title: 'Photo 08', w: 0.49, h: 1.1, url: '/art/paintings/p008.jpg' },
  { title: 'Photo 09', w: 0.51, h: 1.1, url: '/art/paintings/p009.jpg' },
  { title: 'Photo 10', w: 1.47, h: 1.1, url: '/art/paintings/p010.jpg' },
  { title: 'Photo 11', w: 0.62, h: 1.1, url: '/art/paintings/p011.jpg' },
  { title: 'Photo 12', w: 0.51, h: 1.1, url: '/art/paintings/p012.jpg' },
  { title: 'Photo 13', w: 0.62, h: 1.1, url: '/art/paintings/p013.jpg' },
  { title: 'Photo 14', w: 0.83, h: 1.1, url: '/art/paintings/p014.jpg' },
  { title: 'Photo 15', w: 0.68, h: 1.1, url: '/art/paintings/p015.jpg' },
  { title: 'Photo 16', w: 0.83, h: 1.1, url: '/art/paintings/p016.jpg' },
  { title: 'Photo 17', w: 0.86, h: 1.1, url: '/art/paintings/p017.jpg' },
  { title: 'Photo 18', w: 1.04, h: 1.1, url: '/art/paintings/p018.jpg' },
  { title: 'Photo 19', w: 0.51, h: 1.1, url: '/art/paintings/p019.jpg' },
  { title: 'Photo 20', w: 1.04, h: 1.1, url: '/art/paintings/p020.jpg' },
  { title: 'Photo 21', w: 0.51, h: 1.1, url: '/art/paintings/p021.jpg' },
  { title: 'Photo 22', w: 0.62, h: 1.1, url: '/art/paintings/p022.jpg' },
  { title: 'Photo 23', w: 0.62, h: 1.1, url: '/art/paintings/p023.jpg' },
  { title: 'Photo 24', w: 0.82, h: 1.1, url: '/art/paintings/p024.jpg' },
  { title: 'Photo 25', w: 1.18, h: 1.1, url: '/art/paintings/p025.jpg' },
  { title: 'Photo 26', w: 0.62, h: 1.1, url: '/art/paintings/p026.jpg' },
  { title: 'Photo 27', w: 0.62, h: 1.1, url: '/art/paintings/p027.jpg' },
  { title: 'Photo 28', w: 0.83, h: 1.1, url: '/art/paintings/p028.jpg' },
  { title: 'Photo 29', w: 0.52, h: 1.1, url: '/art/paintings/p029.jpg' },
  { title: 'Photo 30', w: 0.55, h: 1.1, url: '/art/paintings/p030.jpg' },
  { title: 'Photo 31', w: 0.52, h: 1.1, url: '/art/paintings/p031.jpg' },
  { title: 'Photo 32', w: 0.82, h: 1.1, url: '/art/paintings/p032.jpg' },
  { title: 'Photo 33', w: 0.83, h: 1.1, url: '/art/paintings/p033.jpg' },
  { title: 'Photo 34', w: 0.62, h: 1.1, url: '/art/paintings/p034.jpg' },
  { title: 'Photo 35', w: 0.65, h: 1.1, url: '/art/paintings/p035.jpg' },
  { title: 'Photo 36', w: 0.82, h: 1.1, url: '/art/paintings/p036.jpg' },
  { title: 'Photo 37', w: 0.91, h: 1.1, url: '/art/paintings/p037.jpg' },
  { title: 'Photo 38', w: 0.93, h: 1.1, url: '/art/paintings/p038.jpg' },
  { title: 'Photo 39', w: 0.62, h: 1.1, url: '/art/paintings/p039.jpg' },
  { title: 'Photo 40', w: 0.62, h: 1.1, url: '/art/paintings/p040.jpg' },
];
