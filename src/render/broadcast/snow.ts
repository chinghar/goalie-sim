import * as THREE from 'three';

/** Ragged soft puff, drawn as one billboard per bit of snow. */
export function snowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  for (let i = 0; i < 26; i++) {
    const a = i * 2.39996, r = Math.sqrt(i / 26) * 19, s = 6 + ((i * 7) % 5) * 1.6;
    const px = 32 + Math.cos(a) * r, py = 32 + Math.sin(a) * r, g = x.createRadialGradient(px, py, 0, px, py, s);
    g.addColorStop(0, 'rgba(255,255,255,0.34)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(c);
}

/** Unlit snow in the shade of the arena light; melts into the ice instead of cutting a hard line where it meets it. */
export function snowMaterial(map: THREE.Texture | null): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, color: '#cfdae4', transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = `varying float vHigh;\n${sh.vertexShader}`.replace('#include <project_vertex>', '#include <project_vertex>\n vHigh = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = `varying float vHigh;\n${sh.fragmentShader}`.replace('#include <alphamap_fragment>', 'diffuseColor.a *= smoothstep(-0.01, 0.13, vHigh);');
  };
  m.customProgramCacheKey = () => 'snow';
  return m;
}
