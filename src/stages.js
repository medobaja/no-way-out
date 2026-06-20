// stages.js — data-driven stage definitions. Each stage sets the maze size and
// how many monsters are active. `dark: true` makes a stage near-pitch-black so
// the player flashlight becomes the main light. Clearing the last stage wins.
export const STAGES = [
  { name: 'Reception',     rooms: 6, monsters: 3, objective: 'keycard' },
  { name: 'Flooded Halls', rooms: 7, monsters: 4, objective: 'fuses', fuses: 2 },
  { name: 'The Dark Maze', rooms: 8, monsters: 5, objective: 'fuses', fuses: 3, dark: true },
  { name: 'The Way Out',   rooms: 9, monsters: 6, objective: 'keycard', dark: true },
];
