import * as THREE from 'three';

/**
 * Rich NHL-style arena environment map: overhead LED banks, center jumbotron glow,
 * subdued bowl horizon, and cool ice-sheet upward bounce, prefiltered with PMREM.
 */
export function arenaEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.MeshBasicMaterial, x: number, y: number, z: number, rx = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.rotation.x = rx;
    scene.add(mesh);
    mats.push(m); geos.push(g);
  };
  // Deep night-game arena shell
  add(new THREE.BoxGeometry(220, 130, 220), new THREE.MeshBasicMaterial({ color: '#060a10', side: THREE.BackSide }), 0, 42, 0);
  // Upward cool-white ice sheet bounce so skates, under-arms, and pads pick up realistic ice fill
  const iceBounce = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  iceBounce.color.setRGB(0.85, 0.94, 1.05);
  add(new THREE.PlaneGeometry(180, 90), iceBounce, 0, -2, 0, Math.PI / 2);
  // Subdued cool-navy horizon band (stands + dasher boards)
  add(new THREE.CylinderGeometry(78, 78, 12, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#1b2738', side: THREE.BackSide }), 0, 4, 0);
  // Crisp overhead stadium LED light banks (high dynamic range for glossy ice & visor speculars)
  for (const x of [-65, -25, 25, 65]) {
    for (const z of [-26, 26]) {
      const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      m.color.setRGB(8.2, 8.6, 9.2);
      add(new THREE.PlaneGeometry(12, 28), m, x, 68, z, Math.PI / 2);
    }
  }
  // Subtle cyan-blue center scoreboard accent glow
  const jGlow = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  jGlow.color.setRGB(1.4, 2.2, 3.2);
  add(new THREE.BoxGeometry(16, 6, 16), jGlow, 0, 46, 0);

  const gen = new THREE.PMREMGenerator(renderer);
  const rt = gen.fromScene(scene, 0.035);
  gen.dispose();
  mats.forEach((m) => m.dispose());
  geos.forEach((g) => g.dispose());
  rt.texture.addEventListener('dispose', () => rt.dispose());
  return rt.texture;
}
