// stages.js — data-driven stage definitions. Each stage sets the maze size and
// how many monsters are active. `dark: true` makes a stage near-pitch-black so
// the player flashlight becomes the main light. Clearing the last stage wins.
// Each stage uses a DIFFERENT kind of objective so the game stays varied:
//   keycard  -> find one keycard        switches -> pull levers in order
//   reach    -> get to the beacon       survive  -> outlast a timed wave
// (fuses + repair are also supported in objectives.js if you want to swap them in.)
export const STAGES = [
  { name: 'Reception',     rooms: 6, monsters: 3, objective: 'keycard' },
  { name: 'Flooded Halls', rooms: 7, monsters: 4, objective: 'switches', switches: 3, theme: 'pool' },
  { name: 'The Sublevels', rooms: 8, monsters: 5, objective: 'reach', theme: 'mixed' },
  // Climax: survive SURVIVE_SECONDS (objectives.js) — the objective ramps the
  // swarm (cap 10->14, faster refills) so these are just the opening baseline.
  { name: 'The Way Out',   rooms: 9, monsters: 10, objective: 'survive', spawnInterval: 1.8, dark: true },
  // The FINAL boss: a dedicated open arena (not a maze) — beating it wins the game.
  { name: 'Tung Tung Tung Sahur', boss: true },
];
