# No Way Out

A **3-player local split-screen co-op horror game** set in the Backrooms, built from scratch in the browser with **Three.js**.

You went in. The rooms don't let you leave. Clear each stage's objective, fight off the monsters, revive your teammates when they go down, and find the way out together.

![Split-screen co-op gameplay](docs/screenshots/split-screen.jpg)

| Main menu | Choose your survivors |
|---|---|
| ![Main menu](docs/screenshots/menu.jpg) | ![Character select](docs/screenshots/lobby.jpg) |

Demoed live at the LIMU Scientific Day booth.

## Features

- **1 to 3 players on one screen.** Dynamic split-screen, one camera per player.
- **Gamepads and keyboard.** Up to 3 controllers (standard mapping). Player 1 can also use keyboard and mouse.
- **5 stages.** Reception → Flooded Halls → The Sublevels → The Way Out → a final boss arena.
- **Objectives.** Find keycards, collect fuses and unlock the exit to move on.
- **Combat.** Pistol and rifle, aim zoom, reload, flashlight, medkits and friendly fire.
- **Co-op revive.** A downed teammate can be revived. If everyone goes down, the stage restarts.
- **Monster AI.** Crawlers, wanderers, mimics, stalkers and corpse ambushers hunt players through the maze, then a 3-phase boss fight.
- **Procedural level dressing.** 29 framed paintings drawn entirely in code on `<canvas>`, plus props, stains and graffiti spread across each maze.
- **Synthesized audio.** Built with the Web Audio API.
- **Character select.** Character, sex, colour, weapon and name for each player.
- **Minimap and HUD.** Each player gets their own.

## Tech

- **Three.js** for rendering, with **Vite** for dev and build.
- Plain modern JavaScript (ES modules). No game engine, no framework.
- About **8,200 lines across 23 modules**. Each module has one job:
  - `level.js`: maze generation
  - `monsters.js`: AI
  - `splitscreen.js`: viewports
  - `input.js`: gamepads and keyboard
  - `audio.js`: Web Audio

```
src/
├── main.js            game loop, menus, stage flow
├── game.js            core game state
├── splitscreen.js     per-player viewports and cameras
├── input.js           gamepads + keyboard/mouse into one input object per player
├── level.js           maze layout, walls, textures
├── stages.js          stage definitions and objectives
├── player.js          movement, health, revive
├── weapons.js         pistol / rifle, aiming, reload
├── monsters.js        monster AI
├── boss.js            boss fight
├── interactables.js   usable props + procedural canvas paintings
├── decorations.js     set-dressing per stage
├── audio.js           Web Audio engine
└── ...
```

## Run it

```bash
npm install
npm run dev      # then open http://localhost:5173
```

Production build: `npm run build`, then `npm run preview`.

## Controls

| Action | Gamepad | Keyboard & mouse (Player 1) |
|---|---|---|
| Move / look | Left stick / right stick | WASD / mouse or arrow keys |
| Shoot / aim | R2 / L2 | Left click / right click |
| Jump | ✕ / A | Space |
| Interact / revive | ○ / B | E |
| Reload / swap weapon | □ / X, △ / Y | R / Q |
| Flashlight / sprint | R1 / L3 | L / Shift |
| Medkit / pause | D-pad ↑ / Options | F / Esc |

## About the assets

This public version ships the **code and wall textures only**. The original booth build used some music, sound clips, cutscene videos and photos that I can't redistribute, so they are not in this repo.

The game is written to run without them:
- Missing sound clips are skipped.
- Missing cutscenes are skipped.
- All paintings are drawn in code.

To add audio, drop your own `.mp3` files into `public/sounds/`, using the names listed in `src/main.js`.

## Author

Designed and built by **Mohamed Osama ALbaaja**, Software Engineering, LIMU, Benghazi.
I built it with AI pair programming (Claude Code): I designed the game and every stage, directed the work and tested it on real hardware.
