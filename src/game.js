// game.js — the main loop. Each frame it: refreshes input, updates every active
// player from their own input, then draws all views via the split-screen renderer.
import * as THREE from 'three';

export class Game {
  constructor(renderer, scene, input, split) {
    this.renderer = renderer;
    this.scene = scene;
    this.input = input;
    this.split = split;

    this.players = [];       // the active players this frame
    this.active = false;     // true once the game has started (mouse locked)
    this.onFrame = null;     // optional callback(dt) run every frame
    this.world = null;       // { effects, combat, monsters, medkits } — set by main.js
    this.demoEnabled = true; // scripted bots drive no-controller slots (toggle: M)
    this.gameOver = false;   // true when all active players are downed
    this.onGameOver = null;  // callback fired once when game over happens
    this.exitPoint = null;   // {x,z} of the current stage's exit
    this.onStageClear = null;// callback fired once when a player reaches the exit
    this.stageCleared = false;
    this.exitUnlocked = false;     // the stage objective gates the exit
    this.onObjectiveComplete = null;
    this.inMenu = true;            // show the live title-screen background, not gameplay
    this.menu = null;              // the menu 3D background (set by main.js)
    this.onMenuRender = null;      // optional draw run after the menu bg (lobby character previews)

    // Timer measures seconds between frames; connect(document) pauses it
    // cleanly when the tab is hidden, avoiding a big time-jump on return.
    this.timer = new THREE.Timer();
    this.timer.connect(document);
    this._animate = this._animate.bind(this);
  }

  setPlayers(players) { this.players = players; }

  start() {
    this.renderer.setAnimationLoop(this._animate);
  }

  _animate() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);

    this.input.update(dt);

    // Title-screen state: render the live menu background instead of gameplay.
    if (this.inMenu) {
      if (this.menu) { this.menu.update(dt); this.menu.render(this.renderer); }
      if (this.onMenuRender) this.onMenuRender(); // lobby: live character previews
      if (this.onFrame) this.onFrame(dt);
      return;
    }

    if (this.active && !this.gameOver) {
      const players = this.players;
      const inputs = players.map((p, i) => {
        // A no-controller slot (not the keyboard player) runs the scripted bot,
        // which also knows how to go revive a downed teammate (via ctx).
        if (this.demoEnabled && p.demoController && !this.input.hasPad(i)) {
          return p.demoController.getInput(dt, { self: p, players });
        }
        return this.input.getPlayerInput(i);
      });

      // Move everyone first...
      for (let i = 0; i < players.length; i++) players[i].update(dt, inputs[i]);

      // ...refresh world matrices so shooting raycasts hit up-to-date positions...
      this.scene.updateMatrixWorld(true);

      // ...then shooting, monsters, medkits, revives, and the game-over check.
      if (this.world) {
        for (let i = 0; i < players.length; i++) {
          players[i].weapons.update(dt, inputs[i], players[i], this.world.combat);
        }
        this.world.monsters.update(dt, players);
        this.world.medkits.update(dt, players);
        this.world.ammo?.update(dt, players);
        this.world.interactables?.update(dt, players, inputs);
        if (this.world.objective) {
          this.world.objective.update(dt, players, inputs);
          if (this.world.objective.complete && !this.exitUnlocked) {
            this.exitUnlocked = true;
            if (this.onObjectiveComplete) this.onObjectiveComplete();
          }
        }
      }
      this._resolveRevives(dt, players, inputs);
      this._checkGameOver(players);
      this._checkExit(players);
    }

    // Effects tick every frame so sparks/blood fade even while paused.
    if (this.world) {
      this.world.effects.update(dt);
    }

    if (this.players.length > 0) {
      this.split.render(this.scene, this.players, this.active && !this.gameOver);
    }

    if (this.onFrame) this.onFrame(dt);
  }

  // A downed player is revived while any living teammate holds interact nearby.
  _resolveRevives(dt, players, inputs) {
    const RANGE = 2.5, TIME = 3.0;
    for (const p of players) p.isReviving = false; // recomputed every frame
    for (let i = 0; i < players.length; i++) {
      const d = players[i];
      if (!d.downed) continue;
      let reviver = null;
      for (let j = 0; j < players.length; j++) {
        if (j === i) continue;
        const r = players[j];
        // Holding interact, in range, and NOT shooting (shooting cancels to defend).
        if (r.downed || !inputs[j].interact || inputs[j].shoot) continue;
        const dist = Math.hypot(r.body.position.x - d.body.position.x, r.body.position.z - d.body.position.z);
        if (dist <= RANGE) { reviver = r; break; }
      }
      if (reviver) {
        reviver.isReviving = true; // rooted in place (can still look around)
        d.reviveProgress += dt / TIME;
        if (d.reviveProgress >= 1) d.revive();
      } else {
        d.reviveProgress = Math.max(0, d.reviveProgress - (dt / TIME) * 0.4);
      }
    }
  }

  _checkGameOver(players) {
    if (!this.gameOver && players.length > 0 && players.every((p) => p.downed)) {
      this.gameOver = true;
      if (this.onGameOver) this.onGameOver();
    }
  }

  // A living player reaching the exit clears the stage.
  _checkExit(players) {
    if (this.stageCleared || !this.exitPoint || !this.exitUnlocked) return;
    for (const p of players) {
      if (p.downed) continue;
      if (Math.hypot(p.body.position.x - this.exitPoint.x, p.body.position.z - this.exitPoint.z) < 2.2) {
        this.stageCleared = true;
        if (this.onStageClear) this.onStageClear();
        return;
      }
    }
  }
}
