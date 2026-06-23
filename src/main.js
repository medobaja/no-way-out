// main.js — builds the world, input, split-screen renderer, players, and the
// game loop. It also drives the "choose 1 or 2 players" start screen (SOLO/DUO)
// and lays out the per-view crosshairs + HUD.
import * as THREE from 'three';
import { createScene, applyMood } from './scene.js';
import { createLevel, setMaxAnisotropy } from './level.js';
import { createMenuScene } from './menu.js';
import { Player } from './player.js';
import { buildCharacter, buildWeaponModel } from './characters.js';
import { Input } from './input.js';
import { SplitScreen } from './splitscreen.js';
import { Game } from './game.js';
import { Effects } from './weapons.js';
import { MonsterManager } from './monsters.js';
import { MedkitManager, AmmoManager } from './pickups.js';
import { Audio } from './audio.js';
import { DemoController } from './demo.js';
import { STAGES } from './stages.js';
import { createObjective } from './objectives.js';
import { Interactables } from './interactables.js';
import { createBossArena } from './bossarena.js';
import { Boss } from './boss.js';

// --- Renderer ---
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById('app').appendChild(renderer.domElement);
setMaxAnisotropy(renderer.capabilities.getMaxAnisotropy()); // for the real wall photo (before any level builds)

// --- World, input, split-screen, loop ---
const env = createScene();
const { scene } = env;
let level = createLevel({ roomsX: STAGES[0].rooms, roomsZ: STAGES[0].rooms, dark: !!STAGES[0].dark });
scene.add(level.group);
const input = new Input(renderer.domElement);
const split = new SplitScreen(renderer);
const game = new Game(renderer, scene, input, split);
game.menu = createMenuScene(); // live 3D background for the title screen

// --- Combat world: things shots can hit, hit effects, sound, monsters, medkits ---
const audio = new Audio();

// Downloaded mp3 clips (served from public/sounds/). Browsers block audio until a
// user gesture, so we init + load on the first key/click, then start menu music.
const SOUND_URLS = {
  menu_music: '/sounds/menu_music.mp3', game_start: '/sounds/game_start.mp3',
  kill_small: '/sounds/kill_small.mp3', death: '/sounds/death.mp3',
  teammate_down: '/sounds/teammate_down.mp3', puzzle_solved: '/sounds/puzzle_solved.mp3',
  button1: '/sounds/button1.mp3', button2: '/sounds/button2.mp3',
  level1: '/sounds/level1.mp3', level2: '/sounds/level2.mp3', level3: '/sounds/level3.mp3', level4: '/sounds/level4.mp3',
  game_finish: '/sounds/game_finish.mp3',
  creepy1: '/sounds/creepy1.mp3', creepy2: '/sounds/creepy2.mp3', creepy3: '/sounds/creepy3.mp3', creepy4: '/sounds/creepy4.mp3',
  creepy5: '/sounds/creepy5.mp3', creepy6: '/sounds/creepy6.mp3', creepy7: '/sounds/creepy7.mp3',
  creepy8: '/sounds/creepy8.mp3', creepy9: '/sounds/creepy9.mp3', creepy10: '/sounds/creepy10.mp3',
  shoot_pistol: '/sounds/shoot_pistol.mp3', shoot_rifle: '/sounds/shoot_rifle.mp3', reload: '/sounds/reload.mp3',
  hurt: '/sounds/hurt.mp3', flashlight: '/sounds/flashlight.mp3', funny1: '/sounds/funny1.mp3', funny2: '/sounds/funny2.mp3',
  boss_intro: '/sounds/boss_intro.mp3', boss_music: '/sounds/boss_music.mp3',
  heal: '/sounds/heal.mp3', kill: '/sounds/kill.mp3',
  box1: '/sounds/box1.mp3', box2: '/sounds/box2.mp3', box3: '/sounds/box3.mp3', // the boxes challenge (Level 2)
};
let audioUnlocked = false;
function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  audio.init();
  audio.loadClips(SOUND_URLS).then(() => { if (game.inMenu) audio.menuMusic(); });
}
window.addEventListener('keydown', unlockAudio);
window.addEventListener('pointerdown', unlockAudio);
const hittables = [...level.solids];                 // walls/floor/ceiling block shots
const effects = new Effects(scene);
const ammo = new AmmoManager({ scene, audio });      // restock crates + monster drops
const monsters = new MonsterManager({ scene, level, hittables, effects, audio, onDamage: registerDamage, onKill: dropLootFor });
monsters.maxActive = STAGES[0].monsters;
const medkits = new MedkitManager({ scene, audio });
medkits.spawn([level.randomFloorPoint(), level.randomFloorPoint(), level.randomFloorPoint()]);
spawnStageAmmo(STAGES[0]);
const interactables = new Interactables(audio);
interactables.set(level.interactables);
game.world = { effects, monsters, medkits, ammo, interactables, combat: { raycaster: new THREE.Raycaster(), hittables, effects, audio, onHit: registerDamage } };

// A killed monster may drop LOOT: usually ammo, sometimes a HEALTH pickup INSTEAD
// (heals + plays heal.mp3). Per kind: `chance` that anything drops at all, and
// `health` = the share of those drops that are health (the rest are ammo). Tougher/
// rarer kinds drop more often (frequent crawlers drop least), so supply scales with
// the fight and you get a steady mix of ammo + the occasional heal. The boss never
// drops (excluded in monsters.js; the arena is stocked with respawning crates).
const LOOT_DROP = {
  crawler: { chance: 0.46, health: 0.30, ammo: { pistol: 8,  rifle: 26 } },
  wanderer:{ chance: 0.66, health: 0.32, ammo: { pistol: 12, rifle: 40 } },
  stalker: { chance: 0.72, health: 0.35, ammo: { pistol: 14, rifle: 46 } },
  mimic:   { chance: 0.72, health: 0.35, ammo: { pistol: 14, rifle: 46 } },
  corpse:  { chance: 0.72, health: 0.35, ammo: { pistol: 14, rifle: 46 } },
};
function dropLootFor(m) {
  const d = LOOT_DROP[m.kind] || LOOT_DROP.wanderer;
  if (Math.random() > d.chance) return; // nothing this kill
  const pos = { x: m.group.position.x, z: m.group.position.z };
  if (Math.random() < d.health) medkits.dropAt(pos);  // a health pickup (heal.mp3 + HP)
  else ammo.dropAt(pos, 1, d.ammo);                   // else ammo (the drop roll already passed → chance 1)
}

// Lay out a stage's RESPAWNING ammo crates. The boss arena has NO kill-drops, so
// it stays well-stocked (6 crates, fast respawn) — a sloppy solo aim can always
// top up. The survival climax has kill-drops backing it up, so it leans a touch
// leaner (5 crates) to feel more resource-tense while staying impossible to
// strand. Ordinary maze stages get a light scattering on top of kill-drops.
function spawnStageAmmo(def) {
  ammo.clear();
  let count, respawn;
  if (def.boss) { count = 6; respawn = 11; }
  else if (def.objective === 'survive') { count = 5; respawn = 13; }
  else { count = 4; respawn = 16; }
  const pts = [];
  for (let i = 0; i < count; i++) pts.push(level.randomFloorPoint());
  ammo.spawn(pts, { amounts: { pistol: 30, rifle: 90 }, respawn });
}
game.exitPoint = level.exitPoint;

// --- Character-select options (what each player can pick in the lobby) ---
const PRESETS = ['detective', 'soldier', 'medic', 'survivor'];
const PRESET_LABEL = { detective: 'Detective', soldier: 'Soldier', medic: 'Medic', survivor: 'Survivor' };
const VARIANTS = ['male', 'female'];
const VARIANT_LABEL = { male: 'Male', female: 'Female' };
const WEAPONS_LIST = ['pistol', 'rifle'];
const WEAPON_LABEL = { pistol: 'Pistol', rifle: 'Rifle' };
const COLORS = [0xff5a4d, 0x4dc3ff, 0x8aff5a, 0xffd24d, 0xc06bff, 0xff8a3a, 0xffffff, 0x35e0d0];
const NAME_POOL = ['NICK', 'MARA', 'COLE', 'RAVEN', 'JONAH', 'ELLA', 'SAGE', 'VOX', 'REED', 'LENA'];
const FIELDS = ['character', 'variant', 'color', 'weapon', 'name'];
const FIELD_LABEL = { character: 'Character', variant: 'Sex', color: 'Color', weapon: 'Weapon', name: 'Name' };
const wrap = (n, m) => ((n % m) + m) % m;
const colorHex = (hex) => '#' + new THREE.Color(hex).getHexString();

// Per-slot chosen config (edited live in the lobby; applied on Start).
const lobbyConfigs = [
  { presetIdx: 0, variantIdx: 0, colorIdx: 0, weaponIdx: 0, name: 'NICK', nameIdx: 0, cursor: 0, nameTyped: false },
  { presetIdx: 1, variantIdx: 1, colorIdx: 1, weaponIdx: 1, name: 'MARA', nameIdx: 1, cursor: 0, nameTyped: false },
];

// Build the active players fresh from the lobby choices. Old players (from a
// previous session) are removed + disposed so nothing accumulates.
const allPlayers = [];
function buildPlayers(count) {
  for (const p of allPlayers) {
    scene.remove(p.body); scene.remove(p.viewModel);
    scene.remove(p.flashlight); scene.remove(p.flashTarget);
    disposeObject3D(p.body); disposeObject3D(p.viewModel);
  }
  allPlayers.length = 0;
  hittables.length = 0; hittables.push(...level.solids);
  for (let i = 0; i < count; i++) {
    const cfg = lobbyConfigs[i];
    const p = new Player(level, {
      preset: PRESETS[cfg.presetIdx], variant: VARIANTS[cfg.variantIdx],
      color: COLORS[cfg.colorIdx], name: (cfg.name || `P${i + 1}`).slice(0, 10),
      weapon: WEAPONS_LIST[cfg.weaponIdx], position: level.spawnPoints[i], audio,
    });
    if (i > 0) p.demoController = new DemoController(i); // bot for no-controller slots
    scene.add(p.body);
    scene.add(p.viewModel); // first-person gun (shown only in this player's own view)
    scene.add(p.flashlight, p.flashTarget); // per-player flashlight (lights all views)
    hittables.push(...p.hitMeshes); // players are shootable (friendly fire)
    allPlayers.push(p);
  }
  return allPlayers.slice();
}

// Free GPU memory for a discarded subtree (geometries, materials, textures).
function disposeObject3D(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
    }
  });
}

// --- DOM references ---
const crosshairsEl = document.getElementById('crosshairs');
const vignettesEl  = document.getElementById('vignettes');
const promptsEl    = document.getElementById('prompts');
const debugEl      = document.getElementById('debug');
const objectiveEl  = document.getElementById('objective');
const stageBannerEl = document.getElementById('stagebanner');
const surviveTimerEl = document.getElementById('survivetimer');
const surviveTimeEl  = surviveTimerEl.querySelector('.st-time');
const menuVignetteEl = document.getElementById('menuvignette');
const menuHintEl   = document.getElementById('menuhint');
const screens = {
  menu: document.getElementById('menu'),
  howto: document.getElementById('howto'),
  credits: document.getElementById('credits'),
  lobby: document.getElementById('lobby'),
  pause: document.getElementById('pause'),
};
const gameOverEl   = document.getElementById('gameover');
const winEl        = document.getElementById('win');
const restartBtn   = document.getElementById('restartBtn');
const winRestartBtn = document.getElementById('winRestartBtn');
const gameoverMenuBtn = document.getElementById('gameoverMenuBtn');
const winMenuBtn   = document.getElementById('winMenuBtn');
const lobbyPlayersEl = document.getElementById('lobbyPlayers');
const lobbyCountValEl = document.getElementById('lobbyCountVal');
const lobbyStartEl = document.getElementById('lobbyStart');
const lobbyCountDecEl = document.getElementById('lobbyCountDec');
const lobbyCountIncEl = document.getElementById('lobbyCountInc');

let started = false;
let viewVignettes = []; // one red hurt-vignette div per player view
let viewPrompts = [];   // one "Hold E to revive" div per player view

// --- Per-view HUD state (health bar, minimap, objective, waypoint, weapon) ---
const hudsEl = document.getElementById('huds');
let hudViews = [];           // one HUD element-bundle per active view
const floatingNumbers = [];  // active floating damage numbers (dealt + taken)
const _vp = new THREE.Vector3(), _vc = new THREE.Vector3(), _vex = new THREE.Vector3();

// Position a crosshair at the centre of each view and a red hurt-vignette +
// revive prompt over each view. DOM uses a top-left origin, so we flip the y
// coming from the split-screen layout (which is bottom-left origin).
function updateOverlays(count) {
  const W = window.innerWidth, H = window.innerHeight;
  const { views } = split.layout(count, W, H);

  crosshairsEl.innerHTML = '';
  vignettesEl.innerHTML = ''; viewVignettes = [];
  promptsEl.innerHTML = ''; viewPrompts = [];
  views.forEach((v) => {
    const top = H - (v.y + v.h); // top-left origin

    const dot = document.createElement('div');
    dot.className = 'crosshair';
    dot.style.left = (v.x + v.w / 2) + 'px';
    dot.style.top = (H - (v.y + v.h / 2)) + 'px';
    crosshairsEl.appendChild(dot);

    const vig = document.createElement('div');
    vig.className = 'vignette';
    vig.style.left = v.x + 'px'; vig.style.top = top + 'px';
    vig.style.width = v.w + 'px'; vig.style.height = v.h + 'px';
    vignettesEl.appendChild(vig); viewVignettes.push(vig);

    const pr = document.createElement('div');
    pr.className = 'reviveprompt';
    pr.style.left = (v.x + v.w / 2) + 'px';
    pr.style.top = (top + v.h * 0.74) + 'px';
    pr.style.display = 'none';
    promptsEl.appendChild(pr); viewPrompts.push(pr);
  });

  buildHuds(views, H);
}

// ===== Per-view HUD =====
// Build one HUD overlay per view (objective banner, minimap, health + teammate
// status, weapon/ammo, exit waypoint, and a floating-damage layer). Rebuilt only
// on start/resize; values are refreshed every frame in updateHuds().
function buildHuds(views, H) {
  hudsEl.innerHTML = '';
  for (const f of floatingNumbers) f.el = null;
  floatingNumbers.length = 0;
  hudViews = views.map((v) => {
    const small = v.h < 430;
    const root = document.createElement('div');
    root.className = 'hud' + (small ? ' small' : '');
    root.style.left = v.x + 'px';
    root.style.top = (H - (v.y + v.h)) + 'px'; // bottom-left origin → top-left
    root.style.width = v.w + 'px';
    root.style.height = v.h + 'px';

    // Objective banner (top)
    const obj = document.createElement('div'); obj.className = 'hud-obj'; root.appendChild(obj);

    // Minimap canvas (top-right)
    const mapSize = Math.round(Math.min(150, Math.max(86, v.w * 0.2)));
    const map = document.createElement('canvas'); map.className = 'hud-map';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    map.width = mapSize * dpr; map.height = mapSize * dpr;
    map.style.width = mapSize + 'px'; map.style.height = mapSize + 'px';
    const mctx = map.getContext('2d'); mctx.scale(dpr, dpr);
    root.appendChild(map);

    // Bottom-left: teammate rows + own HP bar
    const bl = document.createElement('div'); bl.className = 'hud-bl';
    const mates = document.createElement('div'); // teammate rows go here
    const hp = document.createElement('div'); hp.className = 'hud-hp';
    hp.innerHTML = '<span class="lbl">HP</span><div class="hud-bar"><i></i></div>';
    bl.appendChild(mates); bl.appendChild(hp); root.appendChild(bl);

    // Bottom-right: weapon + ammo (mag / reserve, or RELOADING)
    const weap = document.createElement('div'); weap.className = 'hud-weap';
    weap.innerHTML = '<div class="wn"></div><div class="ammo"></div>';
    root.appendChild(weap);

    // Exit waypoint marker (shown only once the exit is unlocked)
    const wp = document.createElement('div'); wp.className = 'hud-wp';
    wp.innerHTML = '<div class="lbl"></div><div class="dia"></div>';
    wp.style.display = 'none'; root.appendChild(wp);

    // Floating-damage layer
    const dmg = document.createElement('div'); dmg.className = 'hud-dmg'; root.appendChild(dmg);

    hudsEl.appendChild(root);
    return {
      root, w: v.w, h: v.h, mapSize,
      obj, map, mctx, mates, hpFill: hp.querySelector('i'),
      weapName: weap.querySelector('.wn'), ammo: weap.querySelector('.ammo'),
      wp, wpLbl: wp.querySelector('.lbl'), dmg,
      mateRows: [], // rebuilt lazily to match the other players
    };
  });
}

// Green > amber > red as health drops.
const hpColor = (frac) => (frac > 0.5 ? '#36d158' : frac > 0.25 ? '#e0a92e' : '#e0392e');

// Big centered M:SS countdown — shown only on the survival climax stage.
function updateSurviveTimer() {
  const obj = game.world && game.world.objective;
  if (obj && obj.kind === 'survive' && !obj.complete) {
    const s = Math.ceil(obj.timeLeft);
    surviveTimeEl.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    surviveTimerEl.classList.remove('hidden');
    surviveTimerEl.classList.toggle('crit', obj.timeLeft <= 10);
    surviveTimerEl.classList.toggle('low', obj.timeLeft > 10 && obj.timeLeft <= 30);
  } else {
    surviveTimerEl.classList.add('hidden');
  }
}

// Refresh every HUD's live values once per frame.
function updateHuds(dt) {
  const players = game.players;
  const unlocked = game.exitUnlocked;
  const objText = game.world.objective ? game.world.objective.hintText() : '';
  const ex = game.exitPoint;

  for (let i = 0; i < hudViews.length; i++) {
    const hud = hudViews[i], p = players[i];
    if (!hud || !p) continue;

    hud.obj.textContent = objText;
    hud.obj.classList.toggle('unlocked', unlocked);

    const frac = Math.max(0, p.health) / p.maxHealth;
    hud.hpFill.style.width = (frac * 100) + '%';
    hud.hpFill.style.background = p.downed ? '#7a1e1e' : hpColor(frac);

    updateMateRows(hud, players, i);
    hud.weapName.textContent = p.weapons.current.name;
    // Ammo: "mag / reserve", or RELOADING; red when fully empty. Only touch the
    // DOM when the value actually changes (avoids a per-frame write × up to 3 views).
    const wc = p.weapons;
    const ammoStr = wc.isReloading ? 'RELOADING…' : (wc.magCount + ' / ' + wc.reserveCount);
    if (ammoStr !== hud._ammoStr) {
      hud._ammoStr = ammoStr;
      hud.ammo.textContent = ammoStr;
      hud.ammo.className = wc.isReloading ? 'ammo reloading'
        : ('ammo' + (wc.magCount === 0 && wc.reserveCount === 0 ? ' empty' : ''));
    }
    drawMinimap(hud, players, i, ex, unlocked);

    // Exit waypoint — only once the objective is solved.
    if (unlocked && ex) {
      _vex.set(ex.x, 1.4, ex.z);
      const pr = projectToView(_vex, p.camera, hud.w, hud.h);
      const dist = Math.round(Math.hypot(p.body.position.x - ex.x, p.body.position.z - ex.z));
      hud.wp.style.display = 'block';
      // Keep the label fully on-screen when the marker clamps to an edge.
      hud.wp.style.left = Math.min(hud.w - 56, Math.max(56, pr.x)) + 'px';
      hud.wp.style.top = Math.min(hud.h - 24, Math.max(24, pr.y)) + 'px';
      hud.wpLbl.textContent = `Exit · ${dist}m`;
    } else {
      hud.wp.style.display = 'none';
    }
  }

  // Floating damage numbers rise + fade, anchored to their world hit point.
  for (let k = floatingNumbers.length - 1; k >= 0; k--) {
    const f = floatingNumbers[k];
    f.age += dt;
    const hud = hudViews[f.vi];
    if (!hud || f.age >= f.life || game.players[f.vi] !== f.player) {
      if (f.el) f.el.remove();
      floatingNumbers.splice(k, 1);
      continue;
    }
    const pr = projectToView(f.world, f.player.camera, hud.w, hud.h);
    if (pr.behind) { f.el.style.display = 'none'; continue; }
    f.el.style.display = '';
    f.el.style.left = pr.x + 'px';
    f.el.style.top = (pr.y - f.age * 38) + 'px';
    f.el.style.opacity = (1 - f.age / f.life).toFixed(2);
  }
}

// Build the teammate rows once (when the roster changes), then refresh values.
function updateMateRows(hud, players, selfIdx) {
  const others = [];
  for (let j = 0; j < players.length; j++) if (j !== selfIdx) others.push(j);
  if (hud.mateRows.length !== others.length) {
    hud.mates.innerHTML = '';
    hud.mateRows = others.map((j) => {
      const row = document.createElement('div'); row.className = 'hud-mate';
      row.innerHTML = `<span class="hud-dot"></span><span class="nm">P${j + 1}</span>` +
        `<div class="hud-bar"><i></i></div><span class="st"></span>`;
      hud.mates.appendChild(row);
      return { j, dot: row.querySelector('.hud-dot'), fill: row.querySelector('i'), st: row.querySelector('.st') };
    });
  }
  for (const r of hud.mateRows) {
    const q = players[r.j];
    r.dot.style.background = colorHex(q.color);
    const frac = Math.max(0, q.health) / q.maxHealth;
    r.fill.style.width = (frac * 100) + '%';
    r.fill.style.background = q.downed ? '#7a1e1e' : hpColor(frac);
    r.st.textContent = q.downed ? 'down' : '';
  }
}

// Top-down minimap: maze bounds, the exit, this player (facing arrow) + mates.
function drawMinimap(hud, players, selfIdx, ex, unlocked) {
  const c = hud.mctx, S = hud.mapSize, b = level.bounds, pad = 9;
  c.clearRect(0, 0, S, S);
  const sx = (S - 2 * pad) / Math.max(1, b.maxX - b.minX);
  const sz = (S - 2 * pad) / Math.max(1, b.maxZ - b.minZ);
  const mx = (x) => pad + (x - b.minX) * sx;
  const mz = (z) => pad + (z - b.minZ) * sz;

  // faint 3x3 grid
  c.strokeStyle = 'rgba(216,207,134,0.14)'; c.lineWidth = 1;
  for (let g = 1; g < 3; g++) {
    const gx = pad + ((S - 2 * pad) * g) / 3, gz = pad + ((S - 2 * pad) * g) / 3;
    c.beginPath(); c.moveTo(gx, pad); c.lineTo(gx, S - pad); c.stroke();
    c.beginPath(); c.moveTo(pad, gz); c.lineTo(S - pad, gz); c.stroke();
  }

  const self = players[selfIdx];
  // guide line self → exit, once unlocked
  if (ex && unlocked) {
    c.strokeStyle = 'rgba(90,255,140,0.7)'; c.lineWidth = 1.5; c.setLineDash([3, 3]);
    c.beginPath(); c.moveTo(mx(self.body.position.x), mz(self.body.position.z)); c.lineTo(mx(ex.x), mz(ex.z)); c.stroke();
    c.setLineDash([]);
  }
  // exit marker "E"
  if (ex) {
    c.fillStyle = unlocked ? '#41e06a' : '#ff4a4a';
    c.font = 'bold 11px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('E', mx(ex.x), mz(ex.z));
  }
  // teammates as colored dots
  for (let j = 0; j < players.length; j++) {
    if (j === selfIdx) continue;
    const q = players[j];
    c.fillStyle = colorHex(q.color); c.globalAlpha = q.downed ? 0.4 : 1;
    c.beginPath(); c.arc(mx(q.body.position.x), mz(q.body.position.z), 3.2, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 1;
  }
  // self as a facing arrow (forward = (-sin yaw, -cos yaw) in world x,z)
  const ax = mx(self.body.position.x), az = mz(self.body.position.z);
  const fx = -Math.sin(self.yaw), fz = -Math.cos(self.yaw);
  const ang = Math.atan2(fz, fx);
  c.save(); c.translate(ax, az); c.rotate(ang);
  c.fillStyle = colorHex(self.color);
  c.beginPath(); c.moveTo(6, 0); c.lineTo(-4, -4); c.lineTo(-4, 4); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 1; c.stroke();
  c.restore();
}

// Project a world point into a view's local pixels; flag if it's behind the lens.
function projectToView(world, cam, w, h) {
  _vc.copy(world).applyMatrix4(cam.matrixWorldInverse); // camera space (looks down -z)
  const behind = _vc.z >= -0.05;
  _vp.copy(world).project(cam);
  let x = (_vp.x * 0.5 + 0.5) * w;
  let y = (1 - (_vp.y * 0.5 + 0.5)) * h;
  if (behind) { x = _vc.x > 0 ? w - 14 : 14; y = h - 16; } // park at a bottom edge as a guide
  x = Math.min(w - 12, Math.max(12, x));
  y = Math.min(h - 12, Math.max(14, y));
  return { x, y, behind };
}

// Damage event sink (wired into weapons + monsters): float "-N" in the relevant
// player views — dealt (yellow) in the attacker's view, taken (red) in the victim's.
function registerDamage(info) {
  if (!info || !info.point) return;
  const { amount, point, attacker, target } = info;
  if (attacker && attacker.camera && !attacker.downed) addFloatingNumber(attacker, point, amount, 'dealt');
  if (target && target.camera) addFloatingNumber(target, point, amount, 'taken');
}

function addFloatingNumber(player, worldPoint, amount, kind) {
  const vi = game.players.indexOf(player);
  if (vi < 0 || !hudViews[vi]) return;
  const el = document.createElement('div');
  el.className = 'dmg ' + kind;
  el.textContent = '-' + Math.round(amount);
  hudViews[vi].dmg.appendChild(el);
  floatingNumbers.push({ player, vi, world: worldPoint.clone(), el, age: 0, life: 0.95 });
}

// ===== Title-screen menu + game state machine =====
const menuItems = Array.from(screens.menu.querySelectorAll('.menuitem'));
const pauseOpts = Array.from(screens.pause.querySelectorAll('.opt'));
let screenState = 'menu'; // 'menu' | 'howto' | 'credits' | 'lobby' | 'pause' | null (playing)
let menuSel = 0, pauseSel = 0, lobbyCount = 1;

function renderMenuSel() { menuItems.forEach((it, i) => it.classList.toggle('selected', i === menuSel)); }
function renderPauseSel() { pauseOpts.forEach((it, i) => it.classList.toggle('selected', i === pauseSel)); }

// ---- Character-select lobby ----
// Each player card carries its OWN focused row, so all players can customise at
// once: the keyboard drives card 1, and controller N drives card N.
let lobbyPreviews = []; // a live 3D character preview per visible slot

function setLobbyCount(n) {
  const c = Math.min(2, Math.max(1, n)); // SOLO (1) or DUO (2) only
  if (c === lobbyCount && lobbyPreviews.length) return;
  lobbyCount = c;
  rebuildLobbyPanels();
}

// Rebuild the player cards + their live previews for the current count.
function rebuildLobbyPanels() {
  for (const p of lobbyPreviews) if (p.character) disposeObject3D(p.character);
  lobbyPreviews = [];
  lobbyPlayersEl.innerHTML = '';
  for (let s = 0; s < lobbyCount; s++) {
    if (lobbyConfigs[s].cursor == null) lobbyConfigs[s].cursor = 0;
    const card = document.createElement('div');
    card.className = 'pcard'; card.dataset.slot = String(s);
    card.innerHTML =
      `<div class="pchead">PLAYER ${s + 1}</div>` +
      `<div class="ppreview"></div>` +
      FIELDS.map((f) =>
        `<div class="prow" data-slot="${s}" data-field="${f}">` +
        `<span class="plabel">${FIELD_LABEL[f]}</span>` +
        `<span class="pval ${f === 'color' ? 'pcolor' : ''}"></span></div>`).join('') +
      `<div class="pinput">${s === 0 ? 'P1: keyboard / pad 1' : 'pad ' + (s + 1)}</div>`;
    lobbyPlayersEl.appendChild(card);
    lobbyPreviews.push(makePreview(s, card.querySelector('.ppreview')));
  }
  // Mouse: hover focuses a row, click cycles its value.
  lobbyPlayersEl.querySelectorAll('.prow').forEach((row) => {
    const s = +row.dataset.slot, f = row.dataset.field;
    row.addEventListener('mouseenter', () => { lobbyConfigs[s].cursor = FIELDS.indexOf(f); renderLobbyCursors(); });
    row.addEventListener('click', () => { lobbyConfigs[s].cursor = FIELDS.indexOf(f); changeFieldValue(s, f, 1); });
  });
  lobbyCountValEl.textContent = String(lobbyCount);
  renderLobbyValues();
  renderLobbyCursors();
}

// Fill in each card's displayed values (+ colour swatch + head tint).
function renderLobbyValues() {
  lobbyPlayersEl.querySelectorAll('.prow').forEach((row) => {
    const s = +row.dataset.slot, f = row.dataset.field, cfg = lobbyConfigs[s];
    const val = row.querySelector('.pval');
    if (f === 'character') val.textContent = PRESET_LABEL[PRESETS[cfg.presetIdx]];
    else if (f === 'variant') val.textContent = VARIANT_LABEL[VARIANTS[cfg.variantIdx]];
    else if (f === 'weapon') val.textContent = WEAPON_LABEL[WEAPONS_LIST[cfg.weaponIdx]];
    else if (f === 'name') val.textContent = cfg.name || '—';
    else if (f === 'color') val.style.background = colorHex(COLORS[cfg.colorIdx]);
  });
  lobbyPlayersEl.querySelectorAll('.pcard').forEach((card) => {
    const s = +card.dataset.slot;
    const hex = colorHex(COLORS[lobbyConfigs[s].colorIdx]);
    card.style.setProperty('--accent', hex);            // card glow + accent strip + header tint
    card.querySelector('.pchead').style.color = hex;
  });
}

// Highlight each slot's focused row (every card shows its own cursor).
function renderLobbyCursors() {
  lobbyPlayersEl.querySelectorAll('.prow').forEach((row) => {
    const s = +row.dataset.slot, f = row.dataset.field;
    row.classList.toggle('sel', FIELDS.indexOf(f) === lobbyConfigs[s].cursor);
  });
}

function moveSlotCursor(s, d) {
  const cfg = lobbyConfigs[s];
  cfg.cursor = Math.min(FIELDS.length - 1, Math.max(0, cfg.cursor + d));
  renderLobbyCursors();
}
function changeSlotField(s, d) { changeFieldValue(s, FIELDS[lobbyConfigs[s].cursor], d); }

// Change one field's value; rebuild that slot's preview when its look changes.
function changeFieldValue(s, field, dir) {
  const cfg = lobbyConfigs[s];
  if (field === 'character') { cfg.presetIdx = wrap(cfg.presetIdx + dir, PRESETS.length); rebuildPreviewChar(s); }
  else if (field === 'variant') { cfg.variantIdx = wrap(cfg.variantIdx + dir, VARIANTS.length); rebuildPreviewChar(s); }
  else if (field === 'color') { cfg.colorIdx = wrap(cfg.colorIdx + dir, COLORS.length); rebuildPreviewChar(s); }
  else if (field === 'weapon') { cfg.weaponIdx = wrap(cfg.weaponIdx + dir, WEAPONS_LIST.length); rebuildPreviewChar(s); }
  else if (field === 'name') {
    cfg.nameIdx = wrap((cfg.nameIdx ?? 0) + dir, NAME_POOL.length);
    cfg.name = NAME_POOL[cfg.nameIdx]; cfg.nameTyped = false;
  }
  renderLobbyValues();
}

// Keyboard name editing (slot 0 = the keyboard player).
function typeNameChar(s, ch) {
  const cfg = lobbyConfigs[s];
  if (!cfg.nameTyped) { cfg.name = ''; cfg.nameTyped = true; }
  if (cfg.name.length < 10) cfg.name += ch;
  renderLobbyValues();
}
function backspaceName(s) {
  const cfg = lobbyConfigs[s];
  cfg.nameTyped = true; cfg.name = cfg.name.slice(0, -1);
  renderLobbyValues();
}

// Warm "studio" backdrop for the preview scenes — a soft radial spotlight glow
// behind the figure (cached + shared across cards).
let _previewBg = null;
function previewBackdropTexture() {
  if (_previewBg) return _previewBg;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 150, 16, 128, 168, 220);
  g.addColorStop(0, '#332c1c'); g.addColorStop(0.5, '#14120c'); g.addColorStop(1, '#060605');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  _previewBg = new THREE.CanvasTexture(c); _previewBg.colorSpace = THREE.SRGBColorSpace;
  return _previewBg;
}

// --- A tiny 3D scene per card: the chosen character on a slow turntable, lit like
//     a character-select "stage" (spotlight backdrop + a glowing pedestal disc whose
//     rim picks up the player's colour). ---
function makePreview(slot, el) {
  const scene = new THREE.Scene();
  scene.background = previewBackdropTexture();
  scene.add(new THREE.HemisphereLight(0xfff1d0, 0x14140e, 1.0));
  const key = new THREE.DirectionalLight(0xffe9c0, 1.75); key.position.set(1.6, 2.8, 2.4); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9ab0ff, 0.65); rim.position.set(-1.8, 1.8, -1.5); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xfff4e0, 0.35); fill.position.set(-0.7, 0.5, 2.6); scene.add(fill);
  // Turntable pedestal: a dark glossy disc + a thin emissive rim ring (tinted to the
  // player's colour in buildPreviewChar).
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.82, 0.08, 40),
    new THREE.MeshStandardMaterial({ color: 0x151109, roughness: 0.5, metalness: 0.45 }));
  disc.position.y = 0.04; scene.add(disc);
  const rimRing = new THREE.Mesh(new THREE.TorusGeometry(0.745, 0.018, 8, 56),
    new THREE.MeshBasicMaterial({ color: 0xe0c068 }));
  rimRing.rotation.x = Math.PI / 2; rimRing.position.y = 0.085; scene.add(rimRing);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
  camera.position.set(0, 1.12, 3.15); camera.lookAt(0, 0.92, 0);
  const holder = new THREE.Group(); holder.rotation.y = Math.PI; scene.add(holder); // face the camera
  const prev = { scene, camera, holder, character: null, el, slot, rimRing };
  buildPreviewChar(prev);
  return prev;
}
function buildPreviewChar(prev) {
  if (prev.character) { prev.holder.remove(prev.character); disposeObject3D(prev.character); }
  const cfg = lobbyConfigs[prev.slot];
  const ch = buildCharacter({ preset: PRESETS[cfg.presetIdx], variant: VARIANTS[cfg.variantIdx], color: COLORS[cfg.colorIdx] });
  const wm = buildWeaponModel(WEAPONS_LIST[cfg.weaponIdx]); // show the chosen weapon held
  wm.position.set(0.16, 1.05, -0.30); ch.add(wm);
  prev.holder.add(ch); prev.character = ch;
  if (prev.rimRing) prev.rimRing.material.color.setHex(COLORS[cfg.colorIdx]); // pedestal rim glows the player's colour
}
function rebuildPreviewChar(slot) {
  const prev = lobbyPreviews.find((p) => p.slot === slot);
  if (prev) buildPreviewChar(prev);
}

// Drawn after the menu corridor each frame (only while the lobby is open):
// render each card's character into that card's preview rect via scissor.
function renderLobbyPreviews() {
  if (screenState !== 'lobby' || !lobbyPreviews.length) return;
  const H = window.innerHeight;
  for (const prev of lobbyPreviews) {
    const r = prev.el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    prev.holder.rotation.y += 0.01;
    const x = Math.floor(r.left), y = Math.floor(H - r.bottom);
    const w = Math.floor(r.width), h = Math.floor(r.height);
    renderer.setScissorTest(true);
    renderer.setScissor(x, y, w, h);
    renderer.setViewport(x, y, w, h);
    prev.camera.aspect = w / h; prev.camera.updateProjectionMatrix();
    renderer.render(prev.scene, prev.camera);
  }
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, window.innerWidth, H);
}
game.onMenuRender = renderLobbyPreviews;

// Show a title-screen menu page (over the live 3D background).
function showMenuScreen(name) {
  screenState = name;
  ['menu', 'howto', 'credits', 'lobby'].forEach((k) => screens[k].classList.toggle('hidden', k !== name));
  screens.pause.classList.add('hidden');
  // Hide the heavy vignette over the lobby so the character previews stay bright.
  menuVignetteEl.classList.toggle('hidden', name === 'lobby');
  game.inMenu = true;
  game.active = false;
  if (name === 'menu') renderMenuSel();
  if (name === 'lobby') rebuildLobbyPanels();
}

function activateMenu() {
  audio.init();
  const a = menuItems[menuSel].dataset.action;
  if (a === 'play') showMenuScreen('lobby');
  else if (a === 'howto') showMenuScreen('howto');
  else if (a === 'credits') showMenuScreen('credits');
  else if (a === 'quit') { window.close(); menuHintEl.textContent = 'Close the browser tab to quit.'; }
}

// ===== Full-screen cinematic video overlay (intro / boss_reveal / boss_defeat /
//       outro). Plays with its OWN audio and covers everything. NON-SKIPPABLE: all
//       input is swallowed until the video ends on its own. SAFETY: if it errors, or
//       overruns (its duration + 2 s, or a backstop before metadata loads), we
//       auto-continue — the game can NEVER freeze on a black screen. =====
let videoPlaying = false;
function playVideo(url, onDone, overlayText) {
  videoPlaying = true;
  const vid = document.createElement('video');
  vid.src = url;
  vid.autoplay = true; vid.playsInline = true; vid.controls = false; vid.preload = 'auto';
  vid.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:cover;background:#000;z-index:300;';
  // Optional big line laid OVER the video (e.g. the boss's dying words, so it reads
  // even if the spoken voice isn't clear). Removed with the video when it ends.
  let overlay = null;
  if (overlayText) {
    overlay = document.createElement('div');
    overlay.textContent = overlayText;
    overlay.style.cssText = 'position:fixed;left:0;right:0;top:15%;z-index:301;text-align:center;padding:0 6%;pointer-events:none;color:#f3e6c0;font:800 clamp(30px,6vw,68px) "Arial Black",Impact,system-ui;letter-spacing:3px;text-shadow:0 3px 18px #000,0 0 36px rgba(0,0,0,0.85);';
    document.body.appendChild(overlay);
  }
  let done = false, safety = 0;
  const finish = () => {
    if (done) return; done = true; videoPlaying = false;
    clearTimeout(safety);
    window.removeEventListener('keydown', swallow, true);
    window.removeEventListener('pointerdown', swallow, true);
    window.removeEventListener('mousedown', swallow, true);
    try { vid.pause(); } catch (e) { /* ignore */ }
    vid.removeAttribute('src'); try { vid.load(); } catch (e) { /* ignore */ }
    vid.remove(); if (overlay) overlay.remove();
    onDone();
  };
  // NON-SKIPPABLE: eat all keyboard/mouse input (capture phase) so nothing reaches the
  // game AND nothing can cut the cutscene short. (Gamepad is ignored via the polls,
  // which bail while videoPlaying.)
  const swallow = (e) => { e.stopImmediatePropagation(); e.preventDefault(); };
  window.addEventListener('keydown', swallow, true);
  window.addEventListener('pointerdown', swallow, true);
  window.addEventListener('mousedown', swallow, true);

  vid.addEventListener('ended', () => { console.log('[cutscene] ended:', url); finish(); });
  vid.addEventListener('error', () => { console.warn('[cutscene] load/decode error → continue:', url, vid.error && vid.error.code); finish(); });
  // SAFETY backstop: continue even if 'ended' never fires (blocked/stuck playback).
  // Before metadata: a fixed backstop. Once we know the duration: that + 2 s.
  const arm = (ms) => { clearTimeout(safety); safety = setTimeout(() => { console.warn('[cutscene] overrun → continue:', url); finish(); }, ms); };
  arm(15000); // pre-metadata backstop
  vid.addEventListener('loadedmetadata', () => { console.log('[cutscene] metadata:', url, 'dur=' + (vid.duration || 0).toFixed(1) + 's'); arm((isFinite(vid.duration) && vid.duration > 0 ? vid.duration + 2 : 15) * 1000); });

  document.body.appendChild(vid);
  // Get it PLAYING and VISIBLE, robustly. Only the intro fires from a real user
  // gesture (Start click); the others fire from game events with no fresh gesture —
  // and a gamepad press is NOT a gesture — so autoplay-WITH-AUDIO can be rejected
  // (NotAllowedError). The video must still appear, so on rejection we fall back to
  // MUTED autoplay (always permitted). CRITICAL: only unmute if the page has user
  // activation — unmuting an autoplaying video with NO activation PAUSES it (which
  // looks like "not playing") — and if an unmute does pause it, revert to muted so it
  // keeps rolling. Net: the video ALWAYS plays (with sound when allowed, else muted)
  // and never freezes or silently skips.
  const hasGesture = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;
  console.log('[cutscene] play:', url, '(hasActivation=' + hasGesture() + ')');
  const p = vid.play();
  if (p && typeof p.then === 'function') {
    p.then(() => console.log('[cutscene] playing with sound:', url)).catch((err) => {
      console.warn('[cutscene] sound play rejected (' + (err && err.name) + ') → muted:', url);
      vid.muted = true;
      vid.play().then(() => {
        console.log('[cutscene] playing muted:', url);
        if (hasGesture()) {                 // safe to bring sound back
          vid.muted = false;
          setTimeout(() => { if (!done && vid.paused) { console.warn('[cutscene] unmute paused it → staying muted:', url); vid.muted = true; vid.play().catch(() => {}); } }, 80);
        }
      }).catch((e2) => console.warn('[cutscene] muted play also failed:', url, e2 && e2.name));
    });
  }
}

function beginGame() {
  audio.init();
  audio.stopMenuMusic();
  screenState = null;
  ['menu', 'howto', 'credits', 'lobby', 'pause'].forEach((k) => screens[k].classList.add('hidden'));
  menuVignetteEl.classList.add('hidden');
  game.inMenu = false; // leave the title; the intro video plays, THEN Level 1 loads
  playVideo('/videos/intro.mp4', enterLevel1);
}

function enterLevel1() {
  // Consume any controller button still held from skipping the intro, so it can't
  // instantly fire a pause on Level 1.
  const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
  if (pads[0]) for (const b of [0, 1, 9]) padEdge(pads[0], 0, b);
  audio.gameStart();
  audio.startAmbience(); // low hum/drone bed + distant one-shots
  started = true;
  game.gameOver = false;
  game.inMenu = false;
  beautyShots.length = 0; monsterShotCd = 0; monsterShotCount = 0; // fresh run → fresh credits screenshots
  game.setPlayers(buildPlayers(lobbyCount));
  loadStage(0);
  updateOverlays(lobbyCount);
  // Go LIVE directly. game.active is normally flipped on by the pointerlock-change
  // handler — but the intro video ends with NO user gesture, so requestPointerLock is
  // rejected and that handler never fires, which left the sim frozen on a black screen
  // ("Level 1 never starts"). Start the sim ourselves (same as resumeGame and the
  // controller path); the keyboard+mouse player just clicks the view to capture the
  // mouse for look + shooting (that click is the gesture).
  game.active = true;
  screenState = null;
  input.lockMouse(); // best-effort; a no-op without a fresh gesture
}

function activatePause() {
  const a = pauseOpts[pauseSel].dataset.action;
  if (a === 'resume') resumeGame();
  else if (a === 'menu') returnToMenu();
}
function resumeGame() {
  screenState = null;
  screens.pause.classList.add('hidden');
  audio.init();
  game.active = true; // resume DIRECTLY so a controller (which can't grab pointer lock) can unpause
  input.lockMouse();  // also re-grab the mouse for the keyboard player (a no-op without a fresh gesture)
}

// Pause to the overlay. Used by the controller Start button (and safe to call from
// anywhere). The keyboard player still pauses the usual way (Esc unlocks the pointer).
function pauseGame() {
  if (screenState === 'pause') return;
  game.active = false;
  screenState = 'pause';
  menuVignetteEl.classList.add('hidden');
  screens.pause.classList.remove('hidden');
  pauseSel = 0; renderPauseSel();
  if (document.pointerLockElement) document.exitPointerLock(); // free the mouse for the menu
}

// Controller pause: the Options/Start button (index 9) toggles pause/resume during
// actual play (not in menus or the win/boss cutscenes). Polled each frame.
function pollPauseButton() {
  if (videoPlaying) return; // cutscenes are non-skippable — ignore the controller too
  if (!started || game.inMenu || game.gameOver || outroPhase || bossCut) return;
  const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
  const p0 = pads[0]; if (!p0) return;
  if (!padEdge(p0, 0, 9)) return; // Options / Start, fresh press
  if (screenState === 'pause') resumeGame();
  else if (screenState === null && game.active) pauseGame();
}
function returnToMenu() {
  started = false;
  game.gameOver = false;
  audio.stopAmbience();
  audio.stopBossMusic();
  audio.stopEnding(); // kill the win-ending song so it never bleeds into the menu
  monsters.reset(); // free any live monsters / boss immediately
  bossEntity = null;
  bossCut = null; bossIntroEl.classList.add('hidden'); // clear any boss intro cutscene
  bossBarEl.classList.add('hidden');
  audio.menuMusic(); // back to the title loop
  gameOverEl.classList.add('hidden');
  winEl.classList.add('hidden');
  outroEl.classList.add('hidden'); outroPhase = null; clearTimeout(creditsTimer); // clear any win ending
  objectiveEl.style.display = 'none';
  if (document.pointerLockElement) document.exitPointerLock();
  showMenuScreen('menu');
}

// Mouse support.
menuItems.forEach((it, i) => {
  it.addEventListener('mouseenter', () => { menuSel = i; renderMenuSel(); });
  it.addEventListener('click', () => { menuSel = i; activateMenu(); });
});
lobbyCountDecEl.addEventListener('click', () => setLobbyCount(lobbyCount - 1));
lobbyCountIncEl.addEventListener('click', () => setLobbyCount(lobbyCount + 1));
lobbyStartEl.addEventListener('click', beginGame);
pauseOpts.forEach((it, i) => {
  it.addEventListener('mouseenter', () => { pauseSel = i; renderPauseSel(); });
  it.addEventListener('click', () => { pauseSel = i; activatePause(); });
});
screens.howto.addEventListener('click', () => showMenuScreen('menu'));
screens.credits.addEventListener('click', () => showMenuScreen('menu'));

// Pointer lock drives active/paused during play; Esc unlocks → pause.
document.addEventListener('pointerlockchange', () => {
  const locked = (document.pointerLockElement === renderer.domElement);
  // During the win ending or the boss-intro cutscene, never pop the pause menu (or
  // anything) over the cinematic.
  if (game.inMenu || game.gameOver || outroPhase || bossCut) { game.active = false; return; }
  if (locked) {
    game.active = true;
    screens.pause.classList.add('hidden');
    screenState = null;
  } else if (started) {
    game.active = false;
    screenState = 'pause';
    menuVignetteEl.classList.add('hidden');
    screens.pause.classList.remove('hidden');
    pauseSel = 0; renderPauseSel();
  }
});

// Click-to-(re)capture the mouse during active play. A cutscene video ends with NO
// user gesture, so the game now goes live UNLOCKED — fully playable on a controller,
// and on keyboard via WASD + arrow-look. The mouse player just clicks their view to
// grab the mouse for mouse-look + shooting (the click itself is the gesture). No-op if
// already locked, in a menu/cutscene, or not in play.
renderer.domElement.addEventListener('mousedown', () => {
  if (!started || game.inMenu || game.gameOver || outroPhase || bossCut || videoPlaying) return;
  if (screenState !== null) return;
  if (!document.pointerLockElement) input.lockMouse();
});

// Gamepad menu navigation (polled each frame while in a menu state).
// Edge-detected per (pad, button) so each controller is read independently.
const _padPrev = {};
function padEdge(pad, padIndex, btn) {
  const key = padIndex + ':' + btn;
  const d = !!(pad && pad.buttons[btn] && pad.buttons[btn].pressed);
  const was = _padPrev[key]; _padPrev[key] = d;
  return d && !was;
}
function pollMenuGamepad() {
  if (videoPlaying || screenState === null) return; // ignore the controller during cutscenes
  const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
  const pad0 = pads[0] || null;

  // The lobby reads ALL controllers: pad N edits player card N at the same time.
  if (screenState === 'lobby') {
    if (pad0) {
      if (padEdge(pad0, 0, 4)) setLobbyCount(lobbyCount - 1); // LB
      if (padEdge(pad0, 0, 5)) setLobbyCount(lobbyCount + 1); // RB
      if (padEdge(pad0, 0, 9)) beginGame();                  // Start
      if (padEdge(pad0, 0, 1)) showMenuScreen('menu');       // B → back
    }
    for (let i = 0; i < lobbyCount; i++) {
      const pad = pads[i]; if (!pad) continue;
      if (padEdge(pad, i, 12)) moveSlotCursor(i, -1); // dpad up
      if (padEdge(pad, i, 13)) moveSlotCursor(i, 1);  // dpad down
      if (padEdge(pad, i, 14)) changeSlotField(i, -1); // dpad left
      if (padEdge(pad, i, 15)) changeSlotField(i, 1);  // dpad right
      if (padEdge(pad, i, 0)) { if (i === 0) beginGame(); else moveSlotCursor(i, 1); } // A
    }
    return;
  }

  if (!pad0) return;
  if (screenState === 'menu') {
    if (padEdge(pad0, 0, 12)) { menuSel = (menuSel + menuItems.length - 1) % menuItems.length; renderMenuSel(); }
    if (padEdge(pad0, 0, 13)) { menuSel = (menuSel + 1) % menuItems.length; renderMenuSel(); }
    if (padEdge(pad0, 0, 0)) activateMenu();
  } else if (screenState === 'howto' || screenState === 'credits') {
    if (padEdge(pad0, 0, 0) || padEdge(pad0, 0, 1)) showMenuScreen('menu');
  } else if (screenState === 'pause') {
    if (padEdge(pad0, 0, 12)) { pauseSel = (pauseSel + pauseOpts.length - 1) % pauseOpts.length; renderPauseSel(); }
    if (padEdge(pad0, 0, 13)) { pauseSel = (pauseSel + 1) % pauseOpts.length; renderPauseSel(); }
    if (padEdge(pad0, 0, 0)) activatePause();
    if (padEdge(pad0, 0, 1)) resumeGame();
  }
}

// --- Game over + restart ---
game.onGameOver = () => {
  audio.playerDeath();
  audio.stopBossMusic(); bossEntity = null; bossBarEl.classList.add('hidden'); // clean boss state so a restart re-runs the intro
  gameOverEl.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock(); // free the cursor for the button
};
restartBtn.addEventListener('click', () => {
  game.gameOver = false;
  loadStage(stageIndex); // fresh attempt at the current stage
  gameOverEl.classList.add('hidden');
  audio.init();
  input.lockMouse();
});
gameoverMenuBtn.addEventListener('click', returnToMenu);

// --- Stage system: rebuild the maze per stage, advance on reaching the exit ---
let stageIndex = 0;
let bannerTimer = 0;
let objective = null;

// Set up the current stage's puzzle (spawns its pickups) and lock the exit.
function setupObjective(def) {
  if (objective) objective.dispose();
  objective = createObjective(def, { level, scene, audio, monsters });
  game.world.objective = objective;
  game.exitUnlocked = ((def.objective || 'none') === 'none');
  level.setExitLocked(!game.exitUnlocked);
  game.exitPoint = level.exitPoint;
  game.stageCleared = false;
}

// When the objective is finished, unlock the exit (turn it green).
game.onObjectiveComplete = () => {
  level.setExitLocked(false);
  audio.unlock?.();
  audio.puzzleSolved?.(); // "anime wow"
};

function disposeLevel(lvl) {
  lvl.group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
    }
  });
}

function showStageBanner(num, name) {
  stageBannerEl.textContent = `STAGE ${num} — ${name}`;
  stageBannerEl.classList.remove('hidden');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => stageBannerEl.classList.add('hidden'), 2500);
}

function loadStage(n) {
  stageIndex = n;
  const def = STAGES[n];

  // Swap the level: the boss stage is a dedicated open arena, the rest are mazes.
  scene.remove(level.group);
  disposeLevel(level);
  level = def.boss ? createBossArena() : createLevel({ roomsX: def.rooms, roomsZ: def.rooms, dark: !!def.dark, theme: def.theme });
  scene.add(level.group);
  if (def.boss) { // dramatic arena: dim + dark-red, but bright enough to read the boss
    env.ambient.color.setHex(0xfff4d6); env.hemi.color.setHex(0xfff6da); env.hemi.groundColor.setHex(0x6b5e2e); // self-contained: undo any themed tint
    env.ambient.intensity = 0.45; env.hemi.intensity = 0.4;
    scene.fog.color.setHex(0x180a0a); scene.background.setHex(0x180a0a);
    scene.fog.near = 6; scene.fog.far = 42;
  } else if (def.theme === 'pool') { // Poolrooms: cool, calm, eerie green — clearly not the yellow Level 0
    env.ambient.intensity = 1.0; env.hemi.intensity = 0.85;
    env.ambient.color.setHex(0xdcefe8); env.hemi.color.setHex(0xe6f6ff); env.hemi.groundColor.setHex(0x3a5a50);
    scene.fog.color.setHex(0x86c2b4); scene.background.setHex(0x86c2b4); // pale green-teal haze
    scene.fog.near = 6; scene.fog.far = 30; // wide poolrooms read open; far halls still fade
  } else if (def.theme === 'mixed') { // Sublevels: lit, multi-zone — a near-neutral wash so each zone's own colour reads (brick warm, pink, white)
    env.ambient.intensity = 0.9; env.hemi.intensity = 0.55;
    env.ambient.color.setHex(0xfff0e2); env.hemi.color.setHex(0xfff4ec); env.hemi.groundColor.setHex(0x4a4038);
    scene.fog.color.setHex(0x46413a); scene.background.setHex(0x46413a); // dim neutral haze so distant zones fade between sub-levels
    scene.fog.near = 5; scene.fog.far = 28;
  } else if (def.dark) { // Level 4 "The Way Out" (survival): kept dim + eerie but BRIGHT
    // ENOUGH to read on a TV (TVs render much darker than a laptop). Raise the global
    // light, pull the fog well back, and swap the near-black haze for a dim blue-grey,
    // so you can clearly see the room, the monsters, and where you're going.
    env.ambient.intensity = 0.6; env.hemi.intensity = 0.5;
    env.ambient.color.setHex(0xccd2e0); env.hemi.color.setHex(0xdce3ef); env.hemi.groundColor.setHex(0x2e333d); // cool grey-blue: tense, not cozy
    scene.fog.color.setHex(0x171c26); scene.background.setHex(0x171c26); // dim blue-grey haze, NOT pitch black
    scene.fog.near = 6; scene.fog.far = 34;
  } else applyMood(env, false); // Level 1 (Reception): the bright, even Level-0 mood

  // Monsters: clear, re-point to the new level, set the stage's cap (none on the boss stage).
  monsters.reset();
  monsters.ctx.level = level;
  monsters.maxActive = def.boss ? 0 : def.monsters;
  monsters.spawnInterval = def.spawnInterval || 7; // survive stages spawn a faster wave
  interactables.set(level.interactables);          // the new level's usable props

  // Rebuild the shootable list (level solids + player hitboxes) and respawn players.
  hittables.length = 0;
  hittables.push(...level.solids);
  game.players.forEach((p, i) => {
    p.level = level;
    p.spawnPos = level.spawnPoints[i % level.spawnPoints.length];
    p.reset();
    hittables.push(...p.hitMeshes);
  });
  // Decoration corpses are shootable — shots splat blood and chip away their HP.
  for (const hit of level.corpses) {
    hit.userData.target = {
      hp: 40,
      takeDamage(dmg) { this.hp -= dmg; if (this.hp <= 0) { const i = hittables.indexOf(hit); if (i >= 0) hittables.splice(i, 1); } },
    };
    hittables.push(hit);
  }

  // Medkits + ammo crates + the stage objective / boss.
  medkits.clear();
  medkits.spawn([level.randomFloorPoint(), level.randomFloorPoint(), level.randomFloorPoint()]);
  spawnStageAmmo(def);
  if (def.boss) setupBoss(); else setupObjective(def);

  // Grab a bright establishing screenshot for the credits a beat after the stage
  // settles (skip the pitch-dark survive stage; the boss arena IS wanted).
  beautyTimer = def.dark ? 0 : 1.2;

  showStageBanner(n + 1, def.name);
}

// ===== Final boss =====
const bossBarEl  = document.getElementById('bossbar');
const bossNameEl = bossBarEl.querySelector('.bb-name');
const bossFillEl = bossBarEl.querySelector('.bb-fill');
let bossEntity = null;
let bossCut = null; // boss intro cutscene phase: null | 'reveal' | 'speak'

function setupBoss() {
  if (objective) { objective.dispose(); objective = null; }
  game.world.objective = null;       // the boss IS the objective
  game.exitUnlocked = false; game.exitPoint = null;
  const hp = 4400 * Math.max(1, game.players.length); // bigger, tankier boss; scales to team size
  bossEntity = new Boss(
    {
      scene, level, hittables, effects, audio,
      onDamage: registerDamage, onDefeated: onBossDefeated,
      // The boss is the SOURCE of the horde: he calls waves of ELITE adds (tougher,
      // bigger, harder-hitting) throughout the fight. Cap the ADDS at 7 so it stays
      // smooth on split-screen AND fair — adds drop ammo when you kill them.
      onSummon: (x, z) => {
        const adds = monsters.monsters.reduce((n, m) => n + (m.kind !== 'boss' ? 1 : 0), 0);
        if (adds < 7) monsters.forceSpawn(Math.random() < 0.65 ? 'crawler' : 'wanderer', { x, z }, { tough: true });
      },
    },
    level.bossSpawn, hp
  );
  monsters.monsters.push(bossEntity); // updated by the MonsterManager loop once the fight starts
  bossNameEl.textContent = bossEntity.name;
  startBossIntro(); // dramatic reveal → the boss speaks → fight begins + music loops
}

function onBossDefeated() {
  bossCut = 'death';            // keep input + HUD locked while the defeat video plays
  bossBarEl.classList.add('hidden');
  audio.stopBossMusic();        // silence the fight music — the video carries its own audio
  monsters.clearAdds();         // clear the summoned horde
  game.active = false;
  if (document.pointerLockElement) document.exitPointerLock();
  // The boss_defeat.mp4 cinematic (he cries out + crumbles) shows the death now, so
  // tear the body down — the full-screen video covers the arena behind it.
  const b = bossEntity;
  monsters.monsters = monsters.monsters.filter((m) => m !== b);
  if (b) b.disposeNow();
  bossEntity = null;
  // Defeat video → on end/skip, continue into the existing win flow (outro.mp4 → credits).
  playVideo('/videos/boss_defeat.mp4', () => { bossCut = null; startOutro(); }, 'YOU HAVE DEFEATED ME...');
}

function updateBossBar() {
  if (bossEntity && !bossEntity.dead && !bossCut) {
    bossFillEl.style.width = (Math.max(0, bossEntity.health) / bossEntity.maxHealth * 100) + '%';
    bossBarEl.classList.remove('hidden');
  } else {
    bossBarEl.classList.add('hidden');
  }
}

// ===== Boss reveal: TWO stages. First the boss_reveal.mp4 cinematic plays FULL-SCREEN
//       (its OWN audio — roar / war-drums / wooden thud). When it ends, the OLD in-engine
//       reveal runs: a dramatic camera push onto the looming boss while boss_intro.mp3
//       ("tung tung tung") plays, then he SPEAKS his line in big text — THEN the fight
//       begins and boss_music loops. No overlapping audio: the video has fully ended
//       before boss_intro.mp3 starts, and boss_music only starts with the fight. =====
const bossIntroEl = document.getElementById('bossintro');
const biNameEl = bossIntroEl.querySelector('.bi-name');
const biLineEl = bossIntroEl.querySelector('.bi-line');
const BOSS_REVEAL = 5.5, BOSS_SPEAK = 3.0; // seconds: loom-in, then the spoken line
const BOSS_LINES = ['YOU WILL DIE HERE.', 'THERE IS NO MORE ESCAPE.', 'THIS IS WHERE YOU ROT.'];
let bossCutT = 0, bossCutLine = '';

function startBossIntro() {
  bossCut = 'reveal';     // VIDEO phase: keeps input + HUD locked while boss_reveal.mp4 plays
  game.active = false;    // freeze the sim behind the video
  bossIntroEl.classList.add('hidden'); // the text overlay belongs to the in-engine reveal, not the video
  bossBarEl.classList.add('hidden');
  audio.stopAmbience?.();  // silence the ambience bed so ONLY the video's audio plays
  // The video carries its own reveal audio; when it ENDS, run the in-engine reveal.
  playVideo('/videos/boss_reveal.mp4', startBossInEngineReveal);
}

// After boss_reveal.mp4 ends: the in-engine reveal. The boss looms while boss_intro.mp3
// ("tung tung tung") plays and the camera pushes in, then he speaks his line; driven
// frame-by-frame by updateBossIntro() until it hands off to beginBossFight().
function startBossInEngineReveal() {
  bossCut = 'loom'; bossCutT = 0;
  game.active = false;     // keep the player sim frozen; we drive the boss + camera by hand
  audio.bossIntro();       // the "tung tung tung" reveal sting (the video has ended — no overlap)
  bossCutLine = BOSS_LINES[Math.floor(Math.random() * BOSS_LINES.length)];
  biNameEl.textContent = bossEntity ? bossEntity.name : 'TUNG TUNG TUNG SAHUR';
  biLineEl.textContent = ''; biLineEl.classList.remove('show');
  bossIntroEl.style.opacity = '0';
  bossIntroEl.classList.remove('hidden');
}

function updateBossIntro(dt) {
  if (!bossEntity || (bossCut !== 'loom' && bossCut !== 'speak')) return;
  bossCutT += dt;
  bossEntity.update(dt, game.players); // looming animation (boss is invulnerable in 'intro')

  // Cinematic camera: dolly in + rise toward the boss's face, with a slow sway.
  const b = bossEntity.group.position;
  const k = Math.min(1, bossCutT / (BOSS_REVEAL + BOSS_SPEAK));
  const dist = 25 - 14 * k, height = 1.4 + 2.1 * k, sway = Math.sin(bossCutT * 0.32) * 3.5;
  const cam = game.players[0] && game.players[0].camera;
  if (cam) { cam.position.set(b.x + sway, height, b.z + dist); cam.lookAt(b.x, 4.4, b.z); }

  bossIntroEl.style.opacity = Math.min(1, bossCutT / 0.8).toFixed(2); // fade the overlay in

  if (bossCut === 'loom' && bossCutT >= BOSS_REVEAL) { // he speaks
    bossCut = 'speak';
    biLineEl.textContent = bossCutLine;
    void biLineEl.offsetWidth; biLineEl.classList.add('show');
    audio.bossSpeak?.(); audio.sting?.();
  }
  if (bossCutT >= BOSS_REVEAL + BOSS_SPEAK) beginBossFight();
}

function beginBossFight() {
  bossCut = null;
  bossIntroEl.classList.add('hidden');
  // Put player 1 at their spawn facing the boss (the video owned the screen meanwhile).
  const p0 = game.players[0];
  if (p0) { p0.yaw = 0; p0.pitch = 0; p0.camera.rotation.set(0, 0, 0); p0.camera.position.set(p0.spawnPos.x, 1.7, p0.spawnPos.z); p0.body.position.set(p0.spawnPos.x, 0, p0.spawnPos.z); }
  bossBarEl.classList.remove('hidden');
  audio.bossMusic();        // the fight music loops (the reveal audio was the video's)
  if (bossEntity) bossEntity.beginFight(); // turn the boss loose
  // Straight into the fight. Like the intro handoff, the reveal video can end with no
  // fresh gesture, so don't depend on pointer lock to un-freeze the sim — start it
  // directly (controller plays as-is; the mouse player clicks their view to re-capture
  // the mouse). Previously this dropped to the pause menu whenever the pointer wasn't
  // held, which was jarring mid-reveal and froze the boss behind a menu.
  game.active = true;
  screenState = null;
  input.lockMouse(); // best-effort; a no-op without a fresh gesture
}

// ===== Win ending: a short cutscene that fades to white, then a credits screen =====
const outroEl       = document.getElementById('outro');
const outroCutEl    = document.getElementById('outroCut');
const outroCreditsEl = document.getElementById('outroCredits');
const outroDarkEl   = outroEl.querySelector('.outro-dark');
const outroWhiteEl  = outroEl.querySelector('.outro-white');
const outroTitleEl  = outroEl.querySelector('.outro-title');
const outroStoryEl  = outroEl.querySelector('.outro-story');
const crShotsEl     = outroEl.querySelector('.cr-shots');
const CUTSCENE_DUR  = 16.0; // ends on the ending song's climax/drop (~16s); the 18.68s song's final swell carries into the credits
let outroPhase = null;      // null | 'video' | 'credits'
let outroT = 0;
let creditsTimer = 0;       // holds the credits on screen for the ending song's full length
const _outroFwd = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const fade01 = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));

// --- Beauty shots for the credits: bright, good-looking frames grabbed during
//     NORMAL gameplay (one per non-dark stage shortly after it loads, plus a few
//     "monster up close" shots) — NOT during the dark cutscene fade. ---
const beautyShots = []; // { url, stage, kind: 'stage' | 'monster' }
let beautyTimer = 0;    // counts down after a stage loads, then grabs an establishing shot
let monsterShotCd = 0;     // throttle for opportunistic monster shots
let monsterShotCount = 0;  // how many monster shots taken this run (capped, so the test is a cheap int)
function captureBeauty(kind) {
  try {
    const u = renderer.domElement.toDataURL('image/jpeg', 0.72);
    if (u && u.length > 2000) {
      beautyShots.push({ url: u, stage: stageIndex, kind });
      if (kind === 'monster') monsterShotCount++;
      if (beautyShots.length > 10) beautyShots.shift();
    }
  } catch (e) { /* ignore */ }
}
// Pick 3 varied shots for the credits: a bright early stage, a monster up close,
// and the boss arena (with fallbacks so it always shows something).
function pickCreditShots() {
  const bossI = STAGES.length - 1;
  const out = [], seen = new Set();
  const add = (s) => { if (s && !out.includes(s)) { out.push(s); seen.add(s.stage); } };
  add(beautyShots.find((s) => s.kind === 'stage' && s.stage === 0));      // yellow Level 0 rooms
  add(beautyShots.find((s) => s.kind === 'monster' && !seen.has(s.stage)) // a monster up close (prefer a new stage)
      || beautyShots.find((s) => s.kind === 'monster'));
  add(beautyShots.find((s) => s.kind === 'stage' && s.stage === bossI));  // the boss arena
  for (const s of beautyShots) { if (out.length >= 3) break; if (!seen.has(s.stage)) add(s); } // fill with fresh looks first
  for (const s of beautyShots) { if (out.length >= 3) break; add(s); }    // then anything left
  return out.slice(0, 3).map((s) => s.url);
}

function startOutro() {
  outroPhase = 'video'; // set FIRST so the pointerlock/input guards lock everything out immediately
  game.active = false; // freeze the sim
  if (document.pointerLockElement) document.exitPointerLock();
  // Silence gameplay audio; the escape VIDEO plays with its OWN audio (in place of
  // the old text win-cutscene). When it ends/skips, roll the credits with the ending
  // song under them.
  audio.stopAmbience();
  audio.stopBossMusic();
  playVideo('/videos/outro.mp4', () => {
    outroEl.classList.remove('hidden');
    showOutroCredits(); // starts the ending song + holds the credits for its full length
  });
}

function showOutroCredits() {
  outroPhase = 'credits';
  // Prime the controller edge state so a button HELD as the credits open can't
  // instantly fire a return — only a FRESH press counts.
  const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
  if (pads[0]) for (const b of [0, 1, 9]) padEdge(pads[0], 0, b);
  outroCutEl.classList.add('hidden');
  crShotsEl.innerHTML = '';
  const shots = pickCreditShots(); // bright gameplay shots grabbed earlier (not the dark fade)
  for (const url of shots) { const img = document.createElement('img'); img.src = url; crShotsEl.appendChild(img); }
  crShotsEl.style.display = shots.length ? '' : 'none';
  outroCreditsEl.classList.remove('hidden');
  void outroCreditsEl.offsetWidth; // reflow so the fade-in transition runs
  outroCreditsEl.classList.add('show');

  // Start the ending song the instant the credits appear, and return to the title the
  // moment the song actually FINISHES — tied to its real 'ended' event, so home happens
  // exactly when the music ends (no sooner, no later). The credits are NON-SKIPPABLE:
  // all key/button/click input is ignored (see the input guards). If the song clip
  // somehow didn't load there's no 'ended' event to wait on, so fall back to a fixed
  // hold purely so the credits can't get stuck forever.
  clearTimeout(creditsTimer);
  audio.gameFinish(() => { if (outroPhase === 'credits') returnToMenu(); });
  if (audio.endingDuration() === 0) {
    creditsTimer = setTimeout(() => { if (outroPhase === 'credits') returnToMenu(); }, 20000);
  }
}

function updateOutro(dt) {
  if (outroPhase !== 'cutscene') return;
  outroT += dt;
  const cam = game.players[0] && game.players[0].camera; // gentle dolly forward + slight rise
  if (cam) { cam.getWorldDirection(_outroFwd); cam.position.addScaledVector(_outroFwd, 0.3 * dt); cam.position.y += 0.05 * dt; }
  // Fades are choreographed to the 18.68s ending song (game_finish.mp3): it enters
  // at ~0.4s, holds a steady body, then DROPS into its climax at ~15s and peaks at
  // ~16s. So: darken + reveal "YOU ESCAPED" as the music enters, hold the title +
  // story through the body, then white out on the build and slam into the credits
  // exactly on the drop/peak (~16s) — the visual climax lands on the musical one.
  outroDarkEl.style.opacity  = (0.82 * fade01(outroT, 0.3, 2.2)).toFixed(3);
  outroTitleEl.style.opacity = fade01(outroT, 1.2, 3.0).toFixed(3);
  outroStoryEl.style.opacity = fade01(outroT, 4.0, 6.0).toFixed(3);
  outroWhiteEl.style.opacity = fade01(outroT, 14.6, 15.9).toFixed(3);
  if (outroT >= CUTSCENE_DUR) showOutroCredits();
}

// The win ending is NON-SKIPPABLE: ignore all input. Clicks on the credits do nothing —
// the credits play fully with the song and auto-return home only when the song ends.
outroEl.addEventListener('click', (e) => { if (outroPhase) { e.preventDefault(); e.stopPropagation(); } });

game.onStageClear = () => {
  if (stageIndex + 1 < STAGES.length) {
    audio.levelComplete(stageIndex + 1); // one clip per level (level1..level4); the boss stage has no jingle
    loadStage(stageIndex + 1);
  } else {
    startOutro(); // final stage cleared → win cutscene, then credits
  }
};
winRestartBtn.addEventListener('click', () => {
  winEl.classList.add('hidden');
  loadStage(0);
  audio.init();
  input.lockMouse();
});
winMenuBtn.addEventListener('click', returnToMenu);

// --- Gamepad/input debug panel (dev only; OFF by default, toggle with backtick `) ---
let showDebug = false;
window.addEventListener('keydown', (e) => {
  // Win ending is NON-SKIPPABLE: swallow ALL keys during BOTH the video and the credits —
  // no key returns early. It auto-returns home only when the song ends.
  if (outroPhase) return;
  if (bossCut) return; // boss intro cutscene: input fully locked
  // Don't let the dev shortcuts (debug `, demo M) eat letters while naming.
  const typingName = screenState === 'lobby' && FIELDS[lobbyConfigs[0].cursor] === 'name';
  if (!typingName && e.code === 'Backquote') { showDebug = !showDebug; return; }
  if (!typingName && e.code === 'KeyM') { game.demoEnabled = !game.demoEnabled; return; }

  if (screenState === 'menu') {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { menuSel = (menuSel + menuItems.length - 1) % menuItems.length; renderMenuSel(); }
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') { menuSel = (menuSel + 1) % menuItems.length; renderMenuSel(); }
    else if (e.code === 'Enter' || e.code === 'Space') activateMenu();
  } else if (screenState === 'howto' || screenState === 'credits') {
    if (['Escape', 'Backspace', 'Enter', 'Space'].includes(e.code)) showMenuScreen('menu');
  } else if (screenState === 'lobby') {
    // Keyboard drives player card 1 (slot 0). Up/down move the focused row,
    // left/right change its value, letters rename, Enter starts.
    const onName = FIELDS[lobbyConfigs[0].cursor] === 'name';
    if (e.code === 'Escape') showMenuScreen('menu');
    else if (e.code === 'Enter') beginGame();
    else if (onName && /^Key[A-Z]$/.test(e.code)) typeNameChar(0, e.key.toUpperCase());
    else if (onName && e.code === 'Space') typeNameChar(0, ' ');
    else if (onName && e.code === 'Backspace') backspaceName(0);
    else if (e.code === 'ArrowUp') moveSlotCursor(0, -1);
    else if (e.code === 'ArrowDown') moveSlotCursor(0, 1);
    else if (e.code === 'ArrowLeft') changeSlotField(0, -1);
    else if (e.code === 'ArrowRight') changeSlotField(0, 1);
    else if (e.code === 'KeyW') moveSlotCursor(0, -1);
    else if (e.code === 'KeyS') moveSlotCursor(0, 1);
    else if (e.code === 'KeyA') changeSlotField(0, -1);
    else if (e.code === 'KeyD') changeSlotField(0, 1);
    else if (e.code === 'Digit1') setLobbyCount(1);
    else if (e.code === 'Digit2') setLobbyCount(2);
  } else if (screenState === 'pause') {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { pauseSel = (pauseSel + pauseOpts.length - 1) % pauseOpts.length; renderPauseSel(); }
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') { pauseSel = (pauseSel + 1) % pauseOpts.length; renderPauseSel(); }
    else if (e.code === 'Enter' || e.code === 'Space') activatePause();
    else if (e.code === 'Escape') resumeGame();
  }
});
game.onFrame = (dt) => {
  // SAFETY NET (defense-in-depth): the sim must run whenever we're in live gameplay.
  // game.active is normally driven by the pointerlock handler / the cutscene handoffs;
  // if any path ever leaves us in gameplay-but-frozen (the "stuck on a black screen"
  // failure), recover here. Deliberately does NOTHING during menus, cutscenes, game
  // over, or an INTENTIONAL pause (screenState === 'pause'), so it can't fight a real
  // pause — it only rescues the illegitimate frozen state.
  if (started && !game.inMenu && !game.gameOver && !outroPhase && !bossCut
      && !videoPlaying && screenState === null && !game.active) {
    game.active = true;
  }
  pollMenuGamepad();
  pollPauseButton(); // controller Start (button 9) pauses/resumes during play
  if (outroPhase) updateOutro(dt); // win cutscene/credits (runs after the frame is rendered)
  else if (bossCut === 'loom' || bossCut === 'speak') updateBossIntro(dt); // in-engine boss reveal AFTER boss_reveal.mp4
  // (boss_reveal.mp4 + boss_defeat.mp4 are full-screen videos — they drive themselves)

  // The win ending is NON-SKIPPABLE: no controller button returns early either — the
  // credits play fully with the song and auto-return home only when the song ends.

  // Bright credits screenshots: grab them during NORMAL gameplay (this runs right
  // after split.render, same task, so toDataURL sees the rendered frame). One
  // establishing shot per non-dark stage + a few opportunistic "monster up close".
  if (game.active && !outroPhase && started) {
    if (beautyTimer > 0) { beautyTimer -= dt; if (beautyTimer <= 0) captureBeauty('stage'); }
    if (monsterShotCd > 0) monsterShotCd -= dt;
    const def = STAGES[stageIndex];
    if (monsterShotCd <= 0 && monsterShotCount < 3 && !def.dark && !def.boss) {
      const p0 = game.players[0];
      const mons = game.world.monsters && game.world.monsters.monsters;
      if (p0 && !p0.downed && mons) {
        p0.camera.getWorldDirection(_camFwd); _camFwd.y = 0; _camFwd.normalize();
        for (const m of mons) {
          if (!m.group || m.dead) continue;
          const dx = m.group.position.x - p0.body.position.x, dz = m.group.position.z - p0.body.position.z;
          const d = Math.hypot(dx, dz);
          if (d > 1.4 && d < 5.5 && (dx / d) * _camFwd.x + (dz / d) * _camFwd.z > 0.6) { // close + roughly in front (on screen)
            captureBeauty('monster'); monsterShotCd = 7; break;
          }
        }
      }
    }
  }

  // Show gameplay HUD only while actually playing (not on the title screens, ending, or boss reveal).
  const showHud = !game.inMenu && started && !outroPhase && !bossCut;
  crosshairsEl.style.display = showHud ? '' : 'none';
  vignettesEl.style.display = showHud ? '' : 'none';
  promptsEl.style.display = showHud ? '' : 'none';
  hudsEl.style.display = showHud ? '' : 'none';
  debugEl.style.display = (showDebug && showHud) ? 'block' : 'none';
  if (!showHud) { surviveTimerEl.classList.add('hidden'); bossBarEl.classList.add('hidden'); return; }

  // --- Big climax countdown (survival stage) + boss health bar (boss stage) ---
  updateSurviveTimer();
  updateBossBar();

  // --- Per-view HUD: health, minimap, objective, waypoint, weapon, damage ---
  updateHuds(dt);

  // --- Per-view HUD: red hurt vignette + "Hold E to revive" prompt ---
  game.players.forEach((pl, i) => {
    if (viewVignettes[i]) viewVignettes[i].style.opacity = (pl.hurtFlash * 0.9).toFixed(3);
    const pr = viewPrompts[i];
    if (!pr) return;
    const isBot = game.demoEnabled && pl.demoController && !input.hasPad(i);
    let show = false, name = '';
    if (!isBot && !pl.downed) {
      for (const other of game.players) {
        if (other !== pl && other.downed) {
          const d = Math.hypot(other.body.position.x - pl.body.position.x, other.body.position.z - pl.body.position.z);
          if (d <= 3.0) { show = true; name = other.name; break; }
        }
      }
    }
    if (show) { pr.textContent = `Hold ○ to revive ${name}`; pr.style.display = 'block'; }
    else {
      // No revive nearby — show an interaction prompt (controller button) if standing
      // by a usable prop (button/radio/TV) or one of the boxes.
      let useText = '';
      if (!isBot && !pl.downed) {
        if (game.world.interactables) {
          const it = game.world.interactables.nearest(pl.body.position.x, pl.body.position.z);
          if (it) useText = it.prompt;
        }
        if (!useText && game.world.objective && game.world.objective.nearPrompt) {
          useText = game.world.objective.nearPrompt(pl.body.position.x, pl.body.position.z) || '';
        }
      }
      if (useText) { pr.textContent = useText; pr.style.display = 'block'; }
      else pr.style.display = 'none';
    }
  });

  // --- Debug panel (toggle with `) ---
  if (!showDebug) return;
  const pads = input.getConnectedPads();
  let txt = `GAMEPADS: ${pads.length} connected   [\` to hide]\n`;
  if (pads.length === 0) txt += '  none — keyboard + mouse drive Player 1\n';
  else pads.forEach((p) => { txt += `  slot ${p.index}: ${p.id.slice(0, 24)}\n`; });

  txt += `STAGE: ${stageIndex + 1}/${STAGES.length} — ${STAGES[stageIndex].name}\n`;
  txt += `DEMO MOTION: ${game.demoEnabled ? 'on' : 'off'}  [M to toggle]\n`;
  txt += `MONSTERS: ${game.world.monsters.count} (max ${game.world.monsters.maxActive})\n`;
  txt += `MEDKITS: ${game.world.medkits.activeCount}/${game.world.medkits.total} active\n`;
  txt += `AMMO CRATES: ${game.world.ammo.activeCount}/${game.world.ammo.total} active\n`;
  txt += `${game.gameOver ? 'GAME OVER\n' : ''}`;
  txt += `\nPLAYERS: ${game.players.length}${started ? '' : '  (choose to start)'}\n`;
  game.players.forEach((pl, i) => {
    const isDemo = game.demoEnabled && pl.demoController && !input.hasPad(i);
    const src = i === 0
      ? (input.hasPad(0) ? 'pad0+kbd' : 'keyboard')
      : (input.hasPad(i) ? `pad${i}` : (isDemo ? 'demo bot' : 'idle'));
    const dn = pl.downed ? ` DOWNED ${Math.round(pl.reviveProgress * 100)}%` : '';
    const w = pl.weapons;
    txt += `  P${i + 1} [${src}] ${w.current.name} ${w.magCount}/${w.reserveCount} hp:${pl.health}${dn}\n`;
  });
  debugEl.textContent = txt.trimEnd();
};

// --- Keep everything sized to the window ---
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  updateOverlays(game.players.length || 1);
});

setupObjective(STAGES[0]);
showMenuScreen('menu');
game.start();
