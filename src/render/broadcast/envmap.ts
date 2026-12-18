import * as THREE from 'three';

/**
 * Arena environment map: bright light-bank rectangles over a dark bowl, prefiltered with PMREM.
 * Built once per mount; dispose the returned texture to free it.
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
  add(new THREE.BoxGeometry(200, 120, 200), new THREE.MeshBasicMaterial({ color: '#0a0d12', side: THREE.BackSide }), 0, 40, 0);
  // Dim glow band where the stands are, so reflections near the horizon are not black.
  add(new THREE.CylinderGeometry(70, 70, 10, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#28303c', side: THREE.BackSide }), 0, 2, 0);
  // Light banks on the ceiling, hotter than 1 so the lighting reads as strong overhead lamps.
  for (const x of [-60, -20, 20, 60]) {
    for (const z of [-25, 25]) {
      const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      m.color.setRGB(7, 7, 6.4);
      add(new THREE.PlaneGeometry(14, 30), m, x, 70, z, Math.PI / 2);
    }
  }
  const gen = new THREE.PMREMGenerator(renderer);
  const rt = gen.fromScene(scene, 0.04);
  gen.dispose();
  mats.forEach((m) => m.dispose());
  geos.forEach((g) => g.dispose());
  rt.texture.addEventListener('dispose', () => rt.dispose());
  return rt.texture;
}
