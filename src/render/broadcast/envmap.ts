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
  const lit = (r: number, g: number, b: number, side: THREE.Side = THREE.DoubleSide) => {
    const m = new THREE.MeshBasicMaterial({ side });
    m.color.setRGB(r, g, b);
    return m;
  };
  add(new THREE.BoxGeometry(260, 130, 220), lit(0.012, 0.016, 0.024, THREE.BackSide), 0, 42, 0); // dark shell
  add(new THREE.PlaneGeometry(190, 84), lit(0.5, 0.54, 0.6), 0, -3, 0, Math.PI / 2); // light bounced up off the ice
  add(new THREE.CylinderGeometry(76, 76, 4, 32, 1, true), lit(0.42, 0.44, 0.48, THREE.BackSide), 0, 0, 0); // white boards
  add(new THREE.CylinderGeometry(84, 100, 26, 32, 1, true), lit(0.05, 0.055, 0.07, THREE.BackSide), 0, 16, 0); // crowd bowl
  // Rows of small bright fixtures: many sharp glints, not one broad glow.
  for (let ix = -3; ix <= 3; ix++) for (let iz = -2.5; iz <= 2.5; iz++) add(new THREE.PlaneGeometry(6, 9), lit(26, 27, 29), ix * 25, 48, iz * 13, Math.PI / 2);
  add(new THREE.BoxGeometry(17, 7, 17), lit(0.7, 1.0, 1.5), 0, 36, 0); // scoreboard

  const gen = new THREE.PMREMGenerator(renderer);
  const rt = gen.fromScene(scene, 0.012);
  gen.dispose();
  mats.forEach((m) => m.dispose());
  geos.forEach((g) => g.dispose());
  rt.texture.addEventListener('dispose', () => rt.dispose());
  return rt.texture;
}
