// menu.js — a LIVE 3D background for the title screen (rendered by the game's
// existing Three.js renderer, single camera = cheap): a dark Backrooms corridor
// receding into black, drifting fog, a flickering ceiling light, and a monster
// silhouette with dim red eyes stirring in the far dark.
import * as THREE from 'three';

export function createMenuScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05040a);
  scene.fog = new THREE.Fog(0x05040a, 4, 28); // corridor recedes into black

  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 200);
  camera.position.set(0, 1.6, 8);

  // --- Corridor (dark Backrooms) ---
  const W = 5, H = 3.2, D = 60, zc = -D / 2 + 8;
  const wallMat  = new THREE.MeshStandardMaterial({ color: 0x4a431f, roughness: 1 });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x2c2711, roughness: 1 });
  const ceilMat  = new THREE.MeshStandardMaterial({ color: 0x18160d, roughness: 1 });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, zc); scene.add(floor);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilMat);
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H, zc); scene.add(ceil);
  const lWall = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat);
  lWall.rotation.y = Math.PI / 2; lWall.position.set(-W / 2, H / 2, zc); scene.add(lWall);
  const rWall = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat);
  rWall.rotation.y = -Math.PI / 2; rWall.position.set(W / 2, H / 2, zc); scene.add(rWall);

  // --- Lighting: dim ambient + a flickering fluorescent panel near the camera ---
  scene.add(new THREE.AmbientLight(0x66603a, 0.22));
  const flick = new THREE.PointLight(0xffe9b0, 1.6, 18, 2);
  flick.position.set(0, H - 0.2, 4); scene.add(flick);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.4), new THREE.MeshBasicMaterial({ color: 0xfff0c0 }));
  panel.rotation.x = Math.PI / 2; panel.position.set(0, H - 0.02, 4); scene.add(panel);
  const deepLight = new THREE.PointLight(0x3a2a4a, 0.5, 22, 2);
  deepLight.position.set(0, H - 0.4, -16); scene.add(deepLight);

  // --- Monster silhouette far down the corridor, with dim red eyes ---
  const monster = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x070709, roughness: 1 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 1.4, 6, 12), darkMat); body.position.y = 1.15; monster.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), darkMat); head.position.y = 2.0; monster.add(head);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff1a1a });
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), eyeMat); eyeL.position.set(-0.13, 2.02, -0.32);
  const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), eyeMat); eyeR.position.set(0.13, 2.02, -0.32);
  monster.add(eyeL, eyeR);
  monster.position.set(0.4, 0, -19); scene.add(monster);

  // --- Drifting fog sprites ---
  const fogTex = makeSoftTex();
  const fog = [];
  for (let i = 0; i < 5; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: fogTex, color: 0x14111a, transparent: true, opacity: 0.4, depthWrite: false }));
    s.scale.setScalar(6 + Math.random() * 5);
    s.position.set((Math.random() - 0.5) * 4, 1 + Math.random() * 1.6, -3 - i * 5);
    s.userData = { speed: 0.1 + Math.random() * 0.18, phase: Math.random() * Math.PI * 2 };
    scene.add(s); fog.push(s);
  }

  let t = 0;
  return {
    scene, camera,
    update(dt) {
      t += dt;
      // flickering light (with occasional dropouts)
      let f = 1.35 + Math.sin(t * 31) * 0.08 + Math.sin(t * 7.3) * 0.18;
      if (Math.random() < 0.05) f -= 0.9;
      flick.intensity = Math.max(0.15, f);
      panel.material.color.setScalar(Math.min(1, flick.intensity / 1.6));
      // monster stirs
      monster.position.x = 0.4 + Math.sin(t * 0.5) * 0.28;
      monster.rotation.y = Math.sin(t * 0.32) * 0.22;
      const g = 0.55 + Math.sin(t * 2.1) * 0.35;
      eyeMat.color.setRGB(g, g * 0.05, g * 0.05);
      // camera sway (subtle life)
      camera.position.x = Math.sin(t * 0.25) * 0.16;
      camera.position.y = 1.6 + Math.sin(t * 0.4) * 0.05;
      camera.lookAt(0, 1.4, -19);
      // drifting fog
      for (const s of fog) {
        s.position.x += Math.sin(t * 0.2 + s.userData.phase) * dt * 0.3;
        s.position.z += s.userData.speed * dt;
        if (s.position.z > 7) s.position.z = -30;
      }
    },
    render(renderer) {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
      renderer.render(scene, camera);
    },
  };
}

function makeSoftTex() {
  const s = 64, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(c);
}
