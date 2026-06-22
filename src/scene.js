// scene.js — the Three.js scene with thick short-range fog (dread + performance:
// it caps how far we have to draw) and simple lighting. The actual level geometry
// (floor, walls, ceiling) is built by level.js and added to this scene.
import * as THREE from 'three';

export function createScene() {
  const scene = new THREE.Scene();
  // Backrooms Level 0: distance fades into a murky YELLOW haze (not black). The
  // fog still caps draw distance (good for 3 split views) but reaches a bit
  // further so corridors recede the way Level 0 should.
  const haze = new THREE.Color(0x5a5029);
  scene.background = haze.clone();
  scene.fog = new THREE.Fog(haze.clone(), 5, 22); // lean on the fog: big open rooms, only ~22m drawn

  // Bright, even, slightly-flat fluorescent lighting — the uncanny "too bright
  // but completely empty" feeling. The glowing ceiling panels (level.js) are the
  // visible sources; these cheap global lights do the actual illumination.
  const ambient = new THREE.AmbientLight(0xfff4d6, 0.9);
  const hemi = new THREE.HemisphereLight(0xfff6da, 0x6b5e2e, 0.85);
  scene.add(ambient, hemi);

  return { scene, ambient, hemi };
}

// Set the lighting + fog mood for a stage. A "dark" stage drops the global light
// to almost nothing and blackens the fog, so the player flashlight becomes the
// primary light source (the few still-lit ceiling panels glow as eerie markers).
export function applyMood(env, dark) {
  const { scene, ambient, hemi } = env;
  // Restore the warm Level-0 light COLOURS (a themed stage like the Poolrooms
  // tints these cooler, so reset them whenever a normal/dark stage loads).
  ambient.color.setHex(0xfff4d6);
  hemi.color.setHex(0xfff6da); hemi.groundColor.setHex(0x6b5e2e);
  if (dark) {
    ambient.intensity = 0.06; hemi.intensity = 0.05;
    scene.fog.color.setHex(0x05060a); scene.background.setHex(0x05060a);
    scene.fog.near = 2; scene.fog.far = 20; // dark: a touch farther so the bigger rooms read, still pitch-black beyond
  } else {
    ambient.intensity = 0.9; hemi.intensity = 0.85;
    scene.fog.color.setHex(0x5a5029); scene.background.setHex(0x5a5029);
    scene.fog.near = 5; scene.fog.far = 28; // see across a wide 20 m room; the far maze still fades into haze
  }
}
