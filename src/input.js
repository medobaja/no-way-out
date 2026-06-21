// input.js — one place that reads ALL input: keyboard, mouse, and up to 3
// gamepads. It hands each player a clean, identical input object so the rest
// of the game never has to care whether a player is on a pad or the keyboard.
//
// Per-player input shape:
//   {
//     move:   { x, y }   // x = strafe (+right), y = forward (+forward), each -1..1
//     look:   { x, y }   // how much to turn this frame, already in radians
//     sprint, jump, shoot, reload, interact, swap, medkit   // button booleans
//   }

const DEADZONE = 0.18;            // ignore tiny stick drift near centre
const MOUSE_SENS = 0.0022;        // radians of turn per pixel of mouse movement
const GAMEPAD_LOOK_SPEED = 2.8;   // radians/second at full right-stick tilt
const TRIGGER_THRESHOLD = 0.4;    // how far a trigger must press to count

// Standard gamepad button layout (the "standard mapping" indices).
const BTN = {
  JUMP:     0,  // Cross (✕) / A — jump (the bottom face button, our most-used action)
  INTERACT: 1,  // Circle (○) / B — interact / revive
  RELOAD:   2,  // Square (□) / X — reload the equipped weapon
  AIM:      6,  // LT — aim down sights (hold)
  FLASH:    3,  // Triangle (△) / Y — toggle flashlight
  SWAP:     5,  // RB — swap weapon
  SHOOT:    7,  // RT — shoot / attack
  SPRINT:  10,  // L3 — click the left stick to run
  MEDKIT:  12,  // D-pad up — use medkit
  // button 9 (Options/Start) = pause/resume — handled in main.js, not per-player input
};

export class Input {
  constructor(domElement) {
    this.domElement = domElement;
    this.isLocked = false;   // is the mouse currently captured?
    this._dt = 0;
    this._pads = [];

    // --- Keyboard state (Player 1 fallback) ---
    this.keys = {
      forward: false, back: false, left: false, right: false,
      lookUp: false, lookDown: false, lookLeft: false, lookRight: false,
      jump: false, sprint: false, reload: false, interact: false, swap: false, medkit: false, aim: false, flashlight: false,
    };
    window.addEventListener('keydown', (e) => this._setKey(e.code, true));
    window.addEventListener('keyup',   (e) => this._setKey(e.code, false));

    // --- Mouse state (Player 1 fallback) ---
    this._accumDX = 0; this._accumDY = 0;   // mouse movement piling up between frames
    this._frameDX = 0; this._frameDY = 0;   // movement captured for the current frame
    this.mouseDown = false;   // left button — shoot
    this.mouseRight = false;  // right button — aim down sights
    const doc = domElement.ownerDocument;
    doc.addEventListener('mousemove', (e) => {
      if (this.isLocked) { this._accumDX += e.movementX; this._accumDY += e.movementY; }
    });
    doc.addEventListener('mousedown', (e) => {
      if (!this.isLocked) return;
      if (e.button === 0) this.mouseDown = true;        // left → shoot
      else if (e.button === 2) this.mouseRight = true;  // right → aim
    });
    doc.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      else if (e.button === 2) this.mouseRight = false;
    });
    // Don't pop the browser context menu when right-clicking to aim.
    doc.addEventListener('contextmenu', (e) => e.preventDefault());
    doc.addEventListener('pointerlockchange', () => {
      this.isLocked = (doc.pointerLockElement === domElement);
    });
  }

  // Ask the browser to capture the mouse (call from a click handler).
  lockMouse() { this.domElement.requestPointerLock(); }

  _setKey(code, pressed) {
    switch (code) {
      case 'KeyW':       this.keys.forward   = pressed; break;
      case 'KeyS':       this.keys.back      = pressed; break;
      case 'KeyA':       this.keys.left      = pressed; break;
      case 'KeyD':       this.keys.right     = pressed; break;
      // Arrow keys = look (so you can turn without the mouse/touchpad, e.g. while
      // holding E to revive — the touchpad is disabled while a key is held).
      case 'ArrowUp':    this.keys.lookUp    = pressed; break;
      case 'ArrowDown':  this.keys.lookDown  = pressed; break;
      case 'ArrowLeft':  this.keys.lookLeft  = pressed; break;
      case 'ArrowRight': this.keys.lookRight = pressed; break;
      case 'Space':                   this.keys.jump     = pressed; break;
      case 'ShiftLeft': case 'ShiftRight': this.keys.sprint = pressed; break;
      case 'KeyR':                    this.keys.reload   = pressed; break;
      case 'KeyE':                    this.keys.interact = pressed; break;
      case 'KeyQ':                    this.keys.swap     = pressed; break;
      case 'KeyF':                    this.keys.medkit   = pressed; break;
      case 'KeyC':                    this.keys.aim      = pressed; break;
      case 'KeyL':                    this.keys.flashlight = pressed; break;
    }
  }

  // Call ONCE per frame, before reading any player input.
  update(dt) {
    this._dt = dt;
    // Fresh snapshot of all gamepads this frame.
    this._pads = navigator.getGamepads ? navigator.getGamepads() : [];
    // Lock in this frame's mouse movement, then reset the accumulator.
    this._frameDX = this._accumDX; this._frameDY = this._accumDY;
    this._accumDX = 0; this._accumDY = 0;
  }

  _deadzone(v) { return Math.abs(v) < DEADZONE ? 0 : v; }
  _btn(pad, i) {
    const b = pad.buttons[i];
    return !!b && (b.pressed || b.value > TRIGGER_THRESHOLD);
  }

  // Get the combined input for a given player (0, 1, or 2).
  getPlayerInput(playerIndex) {
    const out = {
      move: { x: 0, y: 0 }, look: { x: 0, y: 0 },
      sprint: false, jump: false, shoot: false, reload: false, interact: false, swap: false, medkit: false, aim: false,
    };

    // Gamepad in this player's slot (slot 0 -> P1, slot 1 -> P2, ...).
    const pad = this._pads[playerIndex] || null;
    if (pad) {
      out.move.x =  this._deadzone(pad.axes[0] ?? 0);   // left stick X (strafe)
      out.move.y = -this._deadzone(pad.axes[1] ?? 0);   // left stick Y (forward = up = negative)
      out.look.x += this._deadzone(pad.axes[2] ?? 0) * GAMEPAD_LOOK_SPEED * this._dt; // right stick X
      out.look.y += this._deadzone(pad.axes[3] ?? 0) * GAMEPAD_LOOK_SPEED * this._dt; // right stick Y
      out.sprint   = this._btn(pad, BTN.SPRINT);
      out.jump     = this._btn(pad, BTN.JUMP);
      out.shoot    = this._btn(pad, BTN.SHOOT);
      out.reload   = this._btn(pad, BTN.RELOAD);
      out.interact = this._btn(pad, BTN.INTERACT);
      out.swap     = this._btn(pad, BTN.SWAP);
      out.medkit   = this._btn(pad, BTN.MEDKIT);
      out.aim      = this._btn(pad, BTN.AIM);
      out.flashlight = this._btn(pad, BTN.FLASH);
    }

    // Player 1 also accepts keyboard + mouse (so either works seamlessly).
    if (playerIndex === 0) {
      const k = this.keys;
      if (out.move.x === 0 && out.move.y === 0) {
        out.move.x = (k.right ? 1 : 0) - (k.left ? 1 : 0);
        out.move.y = (k.forward ? 1 : 0) - (k.back ? 1 : 0);
      }
      out.look.x += this._frameDX * MOUSE_SENS;
      out.look.y += this._frameDY * MOUSE_SENS;
      // Keyboard look (arrow keys) — works without a mouse/touchpad.
      const KEY_LOOK = 1.8;
      out.look.x += ((k.lookRight ? 1 : 0) - (k.lookLeft ? 1 : 0)) * KEY_LOOK * this._dt;
      out.look.y += ((k.lookDown ? 1 : 0) - (k.lookUp ? 1 : 0)) * KEY_LOOK * this._dt;
      out.sprint   = out.sprint   || k.sprint;
      out.jump     = out.jump     || k.jump;
      out.shoot    = out.shoot    || this.mouseDown;
      out.reload   = out.reload   || k.reload;
      out.interact = out.interact || k.interact;
      out.swap     = out.swap     || k.swap;
      out.medkit   = out.medkit   || k.medkit;
      out.aim      = out.aim      || this.mouseRight || k.aim;
      out.flashlight = out.flashlight || k.flashlight;
    }

    return out;
  }

  // Is there a gamepad in this player's slot right now?
  hasPad(playerIndex) {
    return !!(this._pads && this._pads[playerIndex]);
  }

  // List of currently connected gamepads (for the debug panel).
  getConnectedPads() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const list = [];
    for (let i = 0; i < pads.length; i++) {
      if (pads[i]) list.push({ index: i, id: pads[i].id });
    }
    return list;
  }
}
