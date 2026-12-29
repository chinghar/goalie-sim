import * as THREE from 'three';
import { NOISE_GLSL } from '../materials';
import { goalGlow } from './particles';

// Dasher boards: printed ads, scuffed plastic, and glass. Every brand here is invented.

const BRANDS = ['NORTHSTAR ICE', 'CRESTLINE SPORTS', 'VERTEX PRO', 'ARENA ONE', 'BLUE HARBOR', 'KETTLE & PINE'];

/** One strip of six ads (ADS_FT long). `named` false leaves plain panels (practice rink). */
export function adsTexture(colors: readonly string[], named: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4096; c.height = 96;
  const x = c.getContext('2d')!;
  const w = c.width / BRANDS.length;
  BRANDS.forEach((brand, i) => {
    const light = i % 2 === 1, tone = colors[i % colors.length]!;
    x.fillStyle = light ? '#dde3e9' : tone;
    x.fillRect(i * w + 3, 0, w - 6, 96);
    x.fillStyle = '#d9dfe5';
    x.fillRect(i * w - 3, 0, 6, 96);
    if (!named) return;
    const ink = light ? colors[(i - 1) % colors.length]! : '#f1f4f7';
    x.fillStyle = ink;
    x.font = '800 60px "Barlow Condensed", system-ui, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(brand, (i + 0.54) * w, 52, w * 0.7);
    // A plain mark beside each name: ring, bar, chevron.
    const mx = i * w + w * 0.11;
    x.strokeStyle = x.fillStyle; x.lineWidth = 9; x.lineCap = 'round';
    x.beginPath();
    if (i % 3 === 0) x.arc(mx, 48, 21, 0, Math.PI * 2);
    else if (i % 3 === 1) { x.moveTo(mx - 21, 65); x.lineTo(mx, 27); x.lineTo(mx + 21, 65); }
    else { x.moveTo(mx - 16, 27); x.lineTo(mx - 16, 69); x.moveTo(mx + 3, 27); x.lineTo(mx + 3, 69); x.moveTo(mx + 22, 27); x.lineTo(mx + 22, 69); }
    x.stroke();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Glossy board plastic with panel seams, puck marks and snow dust low down. Vertex colours, or an ad strip. */
export function boardMaterial(map: THREE.Texture | null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: !map, roughness: 0.32, envMapIntensity: 0.45, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = `varying vec3 vAt;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vAt = position;');
    sh.fragmentShader = `varying vec3 vAt;\n${NOISE_GLSL}\n${sh.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        float along = abs(vAt.x) < 72.0 ? vAt.x : vAt.z;
        float px = length(fwidth(vAt)), fine = 1.0 - smoothstep(0.04, 0.3, px);
        float seam = (1.0 - smoothstep(0.0, 0.03 + px, abs(fract(along / 8.0 + 0.5) - 0.5) * 8.0)) * fine;
        // Pucks leave short dark smears, sticks long faint ones; both thin out with height.
        float low = 1.0 - smoothstep(0.3, 3.2, vAt.y);
        float puck = smoothstep(0.74, 0.86, noise3(vec3(along * 1.3, vAt.y * 5.0, 2.0))) * smoothstep(0.35, 0.7, noise3(vec3(along * 0.21, vAt.y, 8.0)));
        float rub = smoothstep(0.62, 0.9, noise3(vec3(along * 0.5, vAt.y * 14.0, 5.0)));
        float grime = clamp((0.62 * puck + 0.28 * rub) * (0.25 + 0.75 * low) * (0.35 + 0.65 * fine), 0.0, 1.0);
        diffuseColor.rgb *= 1.0 - 0.72 * grime;
        diffuseColor.rgb *= 1.0 - 0.45 * seam * step(vAt.y, 3.45);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.84, 0.88), 0.55 * smoothstep(0.2, 0.0, vAt.y - 0.16 * noise3(vec3(along * 2.2, 0.0, 1.0))));
        diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 0.5, 3.5 - vAt.y) + step(3.5, vAt.y)); // shade under the cap rail`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness + 0.35 * grime;');
  };
  m.customProgramCacheKey = () => `boards${map ? 1 : 0}`;
  return m;
}

/** Acrylic: nearly clear face on, reflective at an angle, with smudges and puck haze low on the panel. */
export function glassMaterial(opacity: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, opacity, roughness: 0.06, metalness: 0, envMapIntensity: 2.2, depthWrite: false, side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = goalGlow;
    sh.vertexShader = `varying vec3 vAt;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vAt = position;');
    sh.fragmentShader = `varying vec3 vAt; uniform float uGlow;\n${NOISE_GLSL}\n${sh.fragmentShader}`
      .replace('#include <opaque_fragment>', `
        float facing = abs(dot(normalize(vViewPosition), normal));
        float along = abs(vAt.x) < 72.0 ? vAt.x : vAt.z;
        float smudge = smoothstep(0.5, 0.95, noise3(vec3(along * 0.9, vAt.y * 1.3, 4.0))) * 0.6
          + smoothstep(0.70, 0.9, noise3(vec3(along * 3.0, vAt.y * 9.0, 6.0))) * (1.0 - smoothstep(4.0, 7.5, vAt.y));
        float edge = step(vColor.b, vColor.g - 0.02); // the polished edge strips are the only green faces
        diffuseColor.a = clamp(opacity + 0.05 * smudge + 0.42 * pow(1.0 - facing, 4.0) + 0.5 * edge, 0.0, 0.85);
        // The goal lamp shines through the glass around it.
        float lamp = uGlow * exp(-length(vAt - vec3(100.0, 11.0, 0.0)) / 6.5);
        outgoingLight += vec3(1.0, 0.06, 0.09) * 2.6 * lamp;
        diffuseColor.a = min(0.85, diffuseColor.a + 0.2 * lamp);
        #include <opaque_fragment>`);
  };
  return m;
}
