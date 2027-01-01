import * as THREE from 'three';
import { LOOK, type ArenaPreset } from '../look';
import { NOISE_GLSL } from '../materials';
import { bowlGlsl } from './bowl';

// The upper arena: stands shading, suites and concourse glow, LED boards and light shafts.

/** Concrete rows, lit less the higher they are. */
export function bowlMaterial(light: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = bowlGlsl(light) + sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n vColor.rgb *= 2.6 * bowlLight(position.y);');
  };
  m.customProgramCacheKey = () => `bowl${light}`;
  return m;
}

/** Roof and trusses: dark, but lit back from the lamp banks so the steel can be read. */
export function roofMaterial(bankXs: readonly number[], haze: string): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHaze = { value: new THREE.Color(haze) };
    sh.vertexShader = `varying vec3 vRoof;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRoof = position;');
    sh.fragmentShader = `varying vec3 vRoof; uniform vec3 uHaze;\n${sh.fragmentShader}`.replace('#include <emissivemap_fragment>', `
      float gap = ${(bankXs[1]! - bankXs[0]!).toFixed(1)}, along = abs(fract(vRoof.x / gap + 0.5) - 0.5) * gap; // from the nearest bank
      float pool = exp(-along * along / 60.0) * smoothstep(62.0, 24.0, abs(vRoof.z)) * smoothstep(${(Math.max(...bankXs) + 14).toFixed(1)}, ${(Math.max(...bankXs) - 4).toFixed(1)}, abs(vRoof.x));
      totalEmissiveRadiance += (diffuseColor.rgb + uHaze * 0.35) * ${LOOK.roofLift.toFixed(2)} * (0.3 + 0.7 * pool);`);
  };
  m.customProgramCacheKey = () => 'roof';
  return m;
}

/** Wall behind the last row: lit concourse doorways, a row of suites with people inside, then dark ribbed cladding. */
export function upperWallMaterial(wall: string, glow: ArenaPreset['glow']): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: wall, side: THREE.DoubleSide });
  m.defines = { USE_UV: '' };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSuite = { value: new THREE.Color(glow.suite) };
    sh.uniforms.uLit = { value: glow.suites };
    sh.vertexShader = `varying float vH;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vH = position.y;');
    sh.fragmentShader = `varying float vH; uniform vec3 uSuite; uniform float uLit;\n${NOISE_GLSL}\n${sh.fragmentShader}`.replace('#include <color_fragment>', `
      float id = floor(vUv.x), x = (fract(vUv.x) - 0.5) * 14.0, y = vH - 25.0;
      vec2 w = vec2(fwidth(vUv.x) * 14.0, fwidth(vH)) + 0.02;
      #define BOX(px, py, hx, hy) (smoothstep(hx + w.x, hx - w.x, abs(px)) * smoothstep(hy + w.y, hy - w.y, abs(py)))
      vec3 c = diffuseColor.rgb * ${(2.4 * glow.bowl).toFixed(2)} * (0.7 + 0.5 * smoothstep(0.0, 0.4, abs(fract(x / 2.0) - 0.5)));
      float on = step(0.12, hash3(vec3(id, 1.0, 2.0))) * (0.55 + 0.6 * hash3(vec3(id, 5.0, 3.0))) * uLit;
      // Concourse: every third bay opens onto a warm corridor.
      float door = BOX(x, y - 3.8, 4.6, 3.4) * step(hash3(vec3(id, 9.0, 1.0)), 0.4);
      c = mix(c, uSuite * uLit * (0.10 + 0.22 * smoothstep(1.0, 7.0, y)), door);
      // Suites: glass front, brighter ceiling, back wall art, heads along the rail.
      float glass = BOX(x, y - 12.6, 6.3, 2.9);
      vec3 room = uSuite * on * (0.16 + 0.5 * smoothstep(11.0, 15.4, y));
      room += uSuite * on * 0.9 * BOX(fract(x / 3.2) * 3.2 - 1.6, y - 15.1, 0.7, 0.12);
      float seat = floor(x / 1.5), jx = (fract(x / 1.5) - 0.5) * 1.5, tall = hash3(vec3(id, seat, 4.0));
      float person = step(0.45, tall) * max(smoothstep(0.32 + w.x, 0.32 - w.x, length(vec2(jx, y - 11.6 - tall))), BOX(jx, y - 10.2 - tall * 0.5, 0.5, 1.0 + tall * 0.4));
      room *= 1.0 - 0.8 * person;
      c = mix(c, room, glass);
      c = mix(c, diffuseColor.rgb * 2.2 + uSuite * on * 0.05, BOX(x, y - 9.3, 7.1, 0.35) + BOX(x, y - 15.9, 7.1, 0.3));
      diffuseColor.rgb = c;`);
  };
  m.customProgramCacheKey = () => `upperWall${glow.bowl}`;
  return m;
}

/** LED panel: the picture is broken into round diodes up close and melts into a smooth image far away. `rows` = diode rows. */
export function ledMaterial(map: THREE.CanvasTexture, rows: number, power: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide });
  const size = map.image as HTMLCanvasElement;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 grid = vec2(${((rows * size.width) / size.height).toFixed(1)}, ${rows.toFixed(1)}), cell = vMapUv * grid;
      float fine = 1.0 - smoothstep(0.25, 0.6, max(fwidth(cell.x), fwidth(cell.y)));
      vec3 lit = mix(texture2D(map, vMapUv).rgb, texture2D(map, (floor(cell) + 0.5) / grid).rgb, fine);
      float dot_ = smoothstep(0.5, 0.3, length(fract(cell) - 0.5));
      diffuseColor.rgb = vec3(0.006, 0.007, 0.009) + lit * ${power.toFixed(2)} * mix(1.0, 0.12 + 1.9 * dot_, fine);`);
  };
  m.customProgramCacheKey = () => `led${rows}|${power}`;
  return m;
}

const paint = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
};

export const ribbonTexture = (words = ['MAKE SOME NOISE', 'LET\'S GO', 'DEFENSE', 'GOALIE SIM ARENA']) => paint(2048, 40, (c) => {
  const g = c.createLinearGradient(0, 0, 2048, 0);
  for (const [t, col] of [[0, '#0a2350'], [0.25, '#123f86'], [0.5, '#0a2350'], [0.75, '#123f86'], [1, '#0a2350']] as const) g.addColorStop(t, col);
  c.fillStyle = g;
  c.fillRect(0, 0, 2048, 40);
  c.font = '800 30px "Barlow Condensed", system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  words.forEach((s, i) => {
    c.fillStyle = '#dbe9ff';
    c.fillText(s, 256 + i * 512, 22);
    c.fillStyle = '#4c9bf0';
    for (let k = 0; k < 5; k++) { const x = i * 512 - 34 + k * 14; c.beginPath(); c.moveTo(x, 6); c.lineTo(x + 7, 6); c.lineTo(x + 15, 20); c.lineTo(x + 7, 34); c.lineTo(x, 34); c.lineTo(x + 8, 20); c.fill(); }
  });
});

export const scoreboardTexture = (title = 'NIGHT GAME', under = 'LIVE') => paint(1024, 580, (c) => {
  const g = c.createRadialGradient(512, 250, 40, 512, 290, 640);
  g.addColorStop(0, '#1b4f9a');
  g.addColorStop(1, '#040a16');
  c.fillStyle = g;
  c.fillRect(0, 0, 1024, 580);
  // Rink outline behind the title.
  c.strokeStyle = 'rgba(150,195,255,0.28)';
  c.lineWidth = 6;
  c.beginPath(); c.roundRect(120, 90, 784, 330, 130); c.stroke();
  c.beginPath(); c.arc(512, 255, 84, 0, Math.PI * 2); c.moveTo(512, 90); c.lineTo(512, 420); c.moveTo(390, 90); c.lineTo(390, 420); c.moveTo(634, 90); c.lineTo(634, 420); c.stroke();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#f4f8ff';
  c.font = '800 150px "Barlow Condensed", system-ui, sans-serif';
  c.fillText(title, 512, 200, 900);
  c.fillStyle = '#6fb6ff';
  c.font = '800 104px "Barlow Condensed", system-ui, sans-serif';
  c.fillText(under, 512, 330);
  c.fillStyle = '#0c2a5a';
  c.fillRect(0, 480, 1024, 100);
  c.fillStyle = '#3d8df0';
  c.fillRect(0, 472, 1024, 8);
  c.fillStyle = '#dce9fb';
  c.font = '700 56px "Barlow Condensed", system-ui, sans-serif';
  c.fillText('GOALIE SIM ARENA', 512, 532);
});

/** Light shafts: brightest near the lamp, melting away at the sides and long before the ice, with haze drifting through and faint rays from the lamp's own cells. */
export const BEAM = 0.045;
export function beamMaterial(strength: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPower: { value: BEAM * strength } },
    vertexShader: `varying vec3 vP, vN; varying float vDown; varying vec2 vAround;
      void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; vN = normalize(mat3(modelMatrix) * normal); vDown = uv.y; vAround = normal.xz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    fragmentShader: `varying vec3 vP, vN; varying float vDown; varying vec2 vAround; uniform float uTime, uPower; ${NOISE_GLSL}
      void main() {
        vec3 to = cameraPosition - vP;
        float soft = pow(clamp(abs(dot(normalize(vN), normalize(to))), 0.0, 1.0), 3.5);
        float haze = 0.5 + 0.9 * noise3(vP * vec3(0.09, 0.05, 0.09) + vec3(uTime * 0.05, uTime * 0.02, 0.0));
        haze *= 1.0 + 0.13 * (sin(vAround.x * 23.0 + vAround.y * 9.0) + sin(vAround.y * 31.0 - vAround.x * 14.0)); // rays
        float fade = pow(clamp(1.0 - vDown, 0.0, 1.0), 2.2) * smoothstep(0.0, 0.08, vDown) * smoothstep(8.0, 45.0, length(to));
        gl_FragColor = vec4(vec3(0.80, 0.90, 1.0) * uPower * soft * haze * fade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
