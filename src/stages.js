// stages.js — data-driven stage definitions. Each stage sets the maze size and
// how many monsters are active. `dark: true` makes a stage near-pitch-black so
// the player flashlight becomes the main light. Clearing the last stage wins.
// Each stage uses a DIFFERENT kind of objective so the game stays varied:
//   keycard  -> find one keycard        switches -> pull levers in order
//   reach    -> get to the beacon       survive  -> outlast a timed wave
// (fuses + repair are also supported in objectives.js if you want to swap them in.)
export const STAGES = [
  { name: 'Reception',     rooms: 6, monsters: 3, objective: 'keycard' },
  { name: 'Flooded Halls', rooms: 7, monsters: 4, objective: 'switches', switches: 3 },
  { name: 'The Dark Maze', rooms: 8, monsters: 5, objective: 'reach', dark: true },
  { name: 'The Way Out',   rooms: 9, monsters: 7, objective: 'survive', surviveTime: 35, spawnInterval: 4, dark: true },
];
