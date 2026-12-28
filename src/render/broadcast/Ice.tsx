import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { RINK } from '../../sim/config';
import { MAX_SKATERS, S_GOALIE, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../../sim/snapshot';
import { session } from '../../ui/session';
import { LOOK } from '../look';
import { roundedRect } from '../Rink';
import { skateSprayBuffer, SPRAY_FIELDS, SPRAY_SLOTS } from '../skateController';
import { ICE_LINES } from '../iceLines';
import { wearStrokes } from './iceWear';

const SCRATCH = '#ff0000', SNOW = '#00ff00';
const NO_GROUP = new THREE.Group();

/** Repeating value noise: 64 random cells a side, smoothly joined, four texels each. */
function noiseTile(): THREE.DataTexture {
  const N = 64, K = 4, W = N * K, data = new Uint8Array(W * W);
  const cell = (x: number, y: number) => { const h = Math.sin(((x + N) % N) * 127.1 + ((y + N) % N) * 311.7) * 43758.5453; return h - Math.floor(h); };
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = Math.floor(x / K), j = Math.floor(y / K), u = ease((x % K) / K), v = ease((y % K) / K);
    const a = cell(i, j) * (1 - u) + cell(i + 1, j) * u, b = cell(i, j + 1) * (1 - u) + cell(i + 1, j + 1) * u;
    data[y * W + x] = 255 * (a * (1 - v) + b * v);
  }
  const t = new THREE.DataTexture(data, W, W, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Objects left out of the ice reflection (crowd, glass): costly, and too blurred to miss. */
export const notReflected = new Set<THREE.Object3D>();

const VERTEX = `
  varying vec2 vIce; varying vec3 vIceWorld; varying vec4 vMirror; uniform mat4 uMirrorMatrix;
`;
const FRAGMENT = `
  varying vec2 vIce; varying vec3 vIceWorld; varying vec4 vMirror;
  uniform sampler2D uWear, uMirror; uniform float uMirrorOn; uniform vec3 uRed, uBlue, uCrease, uBoard, uKick;
  #define HALF_X ${RINK.halfLength.toFixed(1)}
  #define HALF_Z ${RINK.halfWidth.toFixed(1)}
  uniform sampler2D uNoise;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  // Smooth noise 0..1 with features one unit across, read from a tile: far cheaper than computing it, and it fades out with distance.
  float soft(vec2 p, float seed) { return texture2D(uNoise, p / 64.0 + vec2(seed * 0.37, seed * 0.73)).r; }
  ${ICE_LINES}
  float streaks(vec2 p, float a, float seed) {
    vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * p;
    q.y += 0.35 * sin(q.x * 0.13 + seed);
    return smoothstep(0.80, 0.97, soft(vec2(q.x * 0.22, q.y * 9.0), seed));
  }
  vec3 iceNormal; float iceRough, iceSnow;
  void iceSurface(inout vec3 albedo) {
    vec2 P = vIce, A = abs(P);
    vec3 V = normalize(cameraPosition - vIceWorld);
    // Paint sits under about half an inch of clear ice.
    vec2 Q = P - vec2(V.x, -V.z) / (V.y + 0.35) * 0.04, B = abs(Q);
    float px = length(fwidth(P));
    float red, blue, cr;
    icePaint(Q, red, blue, cr);

    vec2 wear = texture2D(uWear, P / vec2(${(2 * RINK.halfLength).toFixed(1)}, ${(2 * RINK.halfWidth).toFixed(1)}) + 0.5).rg;
    float broad = soft(P * 0.09, 1.0) * 0.6 + soft(P * 0.31, 5.0) * 0.4;
    // Fine blade scratches, faded out before they can shimmer.
    float near = 1.0 - smoothstep(0.05, 0.22, px);
    float fine = near > 0.0 ? near * (streaks(P, 0.35, 1.0) + streaks(P, 1.9, 7.0) + streaks(P, 2.7, 13.0)) * (0.35 + 0.65 * broad) : 0.0;
    float scratch = clamp(wear.r + 0.42 * fine, 0.0, 1.0);
    // Snow pushed against the boards.
    vec2 q = A - vec2(${(RINK.halfLength - RINK.cornerRadius).toFixed(1)}, ${(RINK.halfWidth - RINK.cornerRadius).toFixed(1)});
    float edge = ${RINK.cornerRadius.toFixed(1)} - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0);
    float drift = soft(P * 1.7, 3.0) * 0.6 + soft(P * 6.0, 9.0) * 0.4 * near + 0.2 * (1.0 - near);
    iceSnow = wear.g + smoothstep(1.3, 0.05, edge + drift * 0.8) * 0.8;
    // Shaved snow the goalie and skaters leave around the crease, and against the posts.
    float rim = (1.0 - smoothstep(0.0, 1.5, abs(cr - 0.35))) * step(B.x, 89.4), posts = 1.0 - smoothstep(0.1, 0.75, length(vec2(B.x - 89.0, B.y - 3.1)));
    iceSnow = clamp(iceSnow + 0.6 * rim * smoothstep(0.5, 0.78, drift) + 0.55 * posts * smoothstep(0.35, 0.6, drift), 0.0, 1.0);

    albedo *= 0.95 + 0.09 * broad;
    albedo = mix(albedo, uCrease, 0.92 * fill(cr));
    albedo = mix(albedo, uBlue, 0.94 * clamp(blue, 0.0, 1.0));
    albedo = mix(albedo, uRed, 0.95 * clamp(red, 0.0, 1.0));
    albedo = mix(albedo, vec3(0.80, 0.85, 0.90), 0.42 * scratch);
    albedo = mix(albedo, vec3(0.83, 0.87, 0.91), 0.85 * iceSnow);
    albedo *= mix(0.62, 1.0, smoothstep(-0.1, 1.1, edge)); // boards shade the ice beside them

    iceRough = clamp(0.10 + 0.07 * broad + 0.34 * scratch + 0.6 * iceSnow, 0.06, 0.95);
    vec2 e = vec2(0.6, 0.0);
    float h0 = soft(P * 0.8, 2.0);
    vec2 slope = vec2(soft((P + e.xy) * 0.8, 2.0) - h0, soft((P + e.yx) * 0.8, 2.0) - h0) * 0.012;
    slope += (vec2(hash(floor(P * 40.0)), hash(floor(P * 40.0) + 7.0)) - 0.5) * 0.10 * near * (scratch + iceSnow);
    iceNormal = normalize(vec3(-slope.x, 1.0, slope.y));
  }
`;

/**
 * The ice: one opaque surface. Paint lines are drawn in the shader (smooth at any distance), the wear texture collects
 * blade marks (red) and snow (green) as players skate, and High adds a blurred mirror image weighted by viewing angle.
 */
export function Ice({ quality, wearScale = 1, boards }: { quality: 'medium' | 'high'; wearScale?: number; boards: { boards: string; kick: string } }) {
  const L = LOOK.ice;
  const parts = useMemo(() => {
    const { halfLength: hl, halfWidth: hw, cornerRadius: cr } = RINK;
    const geometry = new THREE.ShapeGeometry(new THREE.Shape(roundedRect(hl, hw, cr, 32)));
    const k = L.wearPxPerFt;
    const canvas = document.createElement('canvas');
    canvas.width = 2 * hl * k;
    canvas.height = 2 * hw * k;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#000';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.globalCompositeOperation = 'screen';
    c.lineCap = 'round';
    c.strokeStyle = SCRATCH;
    c.lineWidth = 1;
    for (const s of wearStrokes(wearScale)) {
      c.globalAlpha = 0.45 * s.alpha;
      const dx = Math.cos(s.angle) * s.len * 0.5 * k, dy = -Math.sin(s.angle) * s.len * 0.5 * k;
      const px = (s.x + hl) * k, py = (hw - s.y) * k, bend = s.len * (s.alpha - 0.7) * k * 0.5;
      c.beginPath();
      c.moveTo(px - dx, py - dy);
      c.quadraticCurveTo(px + dy * 0.1 + bend, py - dx * 0.1 + bend, px + dx, py + dy);
      c.stroke();
    }
    const wear = new THREE.CanvasTexture(canvas);
    wear.anisotropy = 8;

    // Reflector does the mirrored render; the ice material samples its texture.
    const mirror = quality === 'high' ? new Reflector(geometry, { textureWidth: L.reflectorSize, textureHeight: L.reflectorSize, multisample: 0 }) : null;
    let texture: THREE.Texture = wear;
    if (mirror) {
      texture = mirror.getRenderTarget().texture;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
    }
    const noise = noiseTile();
    const uniforms = {
      uNoise: { value: noise }, uWear: { value: wear }, uMirror: { value: texture }, uMirrorOn: { value: 0 },
      uMirrorMatrix: { value: mirror ? (mirror.material as THREE.ShaderMaterial).uniforms.textureMatrix!.value : new THREE.Matrix4() },
      uRed: { value: new THREE.Color(L.red) }, uBlue: { value: new THREE.Color(L.blue) }, uCrease: { value: new THREE.Color(L.crease) },
      uBoard: { value: new THREE.Color(boards.boards) }, uKick: { value: new THREE.Color(boards.kick) },
    };
    const material = new THREE.MeshStandardMaterial({ color: L.color, roughness: 0.1 });
    material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = VERTEX + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vIce = position.xy; vIceWorld = (modelMatrix * vec4(position, 1.0)).xyz; vMirror = uMirrorMatrix * vec4(position, 1.0);`);
      sh.fragmentShader = FRAGMENT + sh.fragmentShader
        .replace('#include <color_fragment>', 'iceSurface(diffuseColor.rgb);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = iceRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(iceNormal, 0.0)).xyz);')
        .replace('#include <aomap_fragment>', `
          reflectedLight.directSpecular *= ${L.glint.toFixed(2)}; // the key light is a bank of lamps, not one hot spot
          if (uMirrorOn > 0.5) {
            float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
            float fresnel = (0.05 + 0.85 * pow(1.0 - facing, 3.6)) * (1.0 - 0.8 * iceSnow);
            vec2 uv = vMirror.xy / vMirror.w + iceNormal.xz * 0.35;
            float lod = 1.2 + 4.6 * iceRough;
            vec2 spread = vec2(0.004, 0.016) * (0.6 + 3.0 * iceRough);
            vec3 image = textureLod(uMirror, uv, lod).rgb * 0.4;
            image += (textureLod(uMirror, uv + spread * vec2(0.7, 1.0), lod).rgb + textureLod(uMirror, uv - spread * vec2(-0.7, 1.0), lod).rgb) * 0.2;
            image += (textureLod(uMirror, uv + spread * vec2(-1.0, 2.2), lod).rgb + textureLod(uMirror, uv - spread * vec2(1.0, 2.2), lod).rgb) * 0.1;
            reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * 0.3 + min(image, vec3(4.0)) * fresnel * ${L.mirror.toFixed(2)};
            reflectedLight.directDiffuse *= 1.0 - 0.85 * fresnel; // light that bounces off never reaches the paint
            reflectedLight.indirectDiffuse *= 1.0 - 0.85 * fresnel;
          } else {
            // No mirror image: follow the line of sight to the boards, blurred more the further they are.
            vec3 toEye = normalize(cameraPosition - vIceWorld), d = vec3(-toEye.x + iceNormal.x * 2.0, max(toEye.y, 0.01), -toEye.z + iceNormal.z * 2.0);
            float t = min((sign(d.x) * HALF_X - vIceWorld.x) / d.x, (sign(d.z) * HALF_Z - vIceWorld.z) / d.z), h = d.y * t, blur = 0.35 + 0.05 * t;
            float fresnel = (0.04 + 0.62 * pow(1.0 - toEye.y, 4.0)) * (1.0 - 0.75 * iceSnow) * (1.0 - 0.6 * iceRough);
            vec3 board = mix(uBoard, uKick, smoothstep(0.9 + blur * 0.5, 0.9 - blur * 0.5, h)) * smoothstep(3.6 + blur, 3.6 - blur, h);
            reflectedLight.indirectSpecular += board * fresnel;
            reflectedLight.directDiffuse *= 1.0 - 0.8 * fresnel;
            reflectedLight.indirectDiffuse *= 1.0 - 0.8 * fresnel;
          }`);
    };
    material.customProgramCacheKey = () => 'ice';
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.receiveShadow = true;
    mesh.updateMatrixWorld();
    mirror?.matrixWorld.copy(mesh.matrixWorld);

    // Last skater and goalie positions, for blade marks.
    const prevPos = new Float32Array((MAX_SKATERS + 2) * 2);
    prevPos.fill(1e9);
    return { geometry, wear, noise, material, mirror, uniforms, mesh, ctx: c, k, hl, hw, prevPos, frame: 0 };
  }, [quality, L, wearScale, boards]);

  useEffect(() => () => {
    parts.geometry.dispose();
    parts.wear.dispose();
    parts.noise.dispose();
    parts.material.dispose();
    parts.mirror?.dispose();
  }, [parts]);

  // Mirror image, before the main pass (Finish draws at priority 1). VR keeps the environment reflection only.
  useFrame(({ gl, scene, camera }) => {
    const { mirror, mesh, uniforms } = parts;
    const on = mirror !== null && !gl.xr.isPresenting;
    uniforms.uMirrorOn.value = on ? 1 : 0;
    if (!on || scene.userData.compiling) return;
    camera.updateMatrixWorld();
    mesh.visible = false;
    for (const o of notReflected) o.visible = false;
    mirror.onBeforeRender(gl, scene, camera, mirror.geometry, mirror.material as THREE.Material, NO_GROUP);
    for (const o of notReflected) o.visible = true;
    mesh.visible = true;
  }, 0.5);

  // Accumulate twin-blade skate grooves, goalie crease wear, and hard-stop snow scrapes onto the wear texture (about 15 times a second).
  useFrame(() => {
    if (session.mode === 'idle' || session.paused) return;
    if ((++parts.frame & 3) !== 0) return;
    const v = session.view;
    const { ctx, k, hl, hw, prevPos } = parts;
    let dirty = false;

    const totalSlots = MAX_SKATERS + 2; // 0 = shooter, 1..MAX_SKATERS = other skaters, MAX_SKATERS+1 = goalie
    for (let i = 0; i < totalSlots; i++) {
      let sx: number, sy: number;
      let stopIntensity = 0;
      if (i === 0) {
        if (session.otActive) { prevPos[0] = 1e9; continue; }
        sx = v[S_SHOOTER]; sy = v[S_SHOOTER + 1];
        stopIntensity = skateSprayBuffer[2] ?? 0;
      } else if (i <= MAX_SKATERS) {
        const o = S_SKATERS + (i - 1) * SKATER_FIELDS;
        if (v[o + 4] === 0) { prevPos[i * 2] = 1e9; continue; }
        sx = v[o]; sy = v[o + 1];
        if (i < SPRAY_SLOTS) stopIntensity = skateSprayBuffer[i * SPRAY_FIELDS + 2] ?? 0;
      } else {
        sx = v[S_GOALIE]; sy = v[S_GOALIE + 1];
      }
      const ox = prevPos[i * 2], oy = prevPos[i * 2 + 1];
      prevPos[i * 2] = sx; prevPos[i * 2 + 1] = sy;
      if (ox > 1e8) continue;
      const dx = sx - ox, dy = sy - oy;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.25 && dist < 4.5) {
        // Perpendicular unit vector for twin parallel skate blades (~0.24 ft stance separation).
        const px = (-dy / dist) * 0.24, py = (dx / dist) * 0.24;
        const x0 = (ox + hl) * k, y0 = (hw - oy) * k;
        const x1 = (sx + hl) * k, y1 = (hw - sy) * k;
        const offX = px * k, offY = -py * k;

        ctx.strokeStyle = SCRATCH;
        ctx.lineWidth = i === totalSlots - 1 ? 1.35 : 0.95;
        ctx.globalAlpha = i === totalSlots - 1 ? 0.16 : 0.13;
        ctx.beginPath();
        ctx.moveTo(x0 - offX, y0 - offY); ctx.lineTo(x1 - offX, y1 - offY);
        ctx.moveTo(x0 + offX, y0 + offY); ctx.lineTo(x1 + offX, y1 + offY);
        ctx.stroke();

        // Localized powdery snow scrape during hard hockey stops or aggressive cuts
        if (stopIntensity > 0.48) {
          // Fine scraped streaks across the travel line: solid patches pile up into white discs.
          ctx.strokeStyle = SNOW;
          ctx.lineWidth = 1;
          ctx.globalAlpha = Math.min(0.2, (stopIntensity - 0.4) * 0.3);
          ctx.beginPath();
          for (let n = 0; n < 7; n++) {
            const across = (((parts.frame * 5 + n * 11 + i * 7) % 29) / 14 - 1) * 3.6, along = ((parts.frame * 3 + n * 13) % 17) / 17;
            const reach = 0.25 + ((parts.frame + n * 5) % 7) * 0.07;
            const mx = x0 + (x1 - x0) * along + offX * across, my = y0 + (y1 - y0) * along + offY * across;
            ctx.moveTo(mx - (dx / dist) * reach * k, my + (dy / dist) * reach * k);
            ctx.lineTo(mx + (dx / dist) * reach * k, my - (dy / dist) * reach * k);
          }
          ctx.stroke();
        }
        dirty = true;
      }
    }
    if (dirty) parts.wear.needsUpdate = true;
  });

  return <primitive object={parts.mesh} />;
}
