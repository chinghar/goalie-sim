import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RINK } from '../sim/config';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { adsGeometry, boardsGeometry, glassGeometry, lampGeometry, ribbonGeometry, ring, roofGeometry, rowOffset, rowTop, standsGeometry, upperWallGeometry } from './broadcast/arena';
import { adsTexture } from './broadcast/boards';
import { resolveCrowdKits } from './broadcast/bowl';
import { SkaterShadows } from './broadcast/SkaterShadows';
import { ribbonTexture, scoreboardTexture, upperWallMaterial } from './broadcast/upper';
import { prefersReducedMotion } from './feedbackConfig';
import { HomeWin } from './WinShow';
import { homeWinAge, homeWinLevel, houseLights } from './homeWin';
import { IceReflections } from './IceReflections';
import { ICE_LINES } from './iceLines';
import { KeyLight } from './KeyLight';
import { LOOK } from './look';
import { LOW_MAT, LOW_NUMBER_MAT, NOISE_GLSL } from './materials';
import { Rink, roundedRect } from './Rink';

// Low graphics: the same rink and arena with the light painted in. Each group below is one draw call; no shadow maps, mirrors or bloom.

const L = LOOK.low, A = LOOK.arena, S = LOOK.stands;
const PEOPLE = 24, UNIT_FT = 46, VARIANTS = 4; // one strip of the crowd picture: people, length and rows

/** Rows of seated people as flat strips facing the ice: position, picture coordinates and the light on each row. */
function crowdStrips(): THREE.BufferGeometry {
  const segs = ring(S.aisleEveryFt, S.aisleWidthFt), pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  for (let i = 0; i < S.rows; i++) {
    const off = rowOffset(i) + 1.5, y0 = rowTop(i) + 0.7, y1 = y0 + 3.6, v = (i % VARIANTS) / VARIANTS;
    const light = L.crowdNear + (L.crowdFar - L.crowdNear) * (i / (S.rows - 1));
    let u = i * 0.37;
    for (const s of segs) {
      const x0 = s.a.x + s.a.nx * off, z0 = s.a.z + s.a.nz * off, x1 = s.b.x + s.b.nx * off, z1 = s.b.z + s.b.nz * off;
      const du = Math.hypot(x1 - x0, z1 - z0) / UNIT_FT, k = pos.length / 3;
      if (!s.gap) {
        pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0);
        uv.push(u, v, u + du, v, u + du, v + 1 / VARIANTS, u, v + 1 / VARIANTS);
        for (let q = 0; q < 4; q++) col.push(light, light, light * 1.06);
        idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
      u += du;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** What someone in the crowd wears, from two numbers in 0..1. */
export function coatFor(pick: number, shade: number, home: string, away: string): string {
  const { shirts, away: visitors, palette } = LOOK.crowd;
  return pick >= shirts ? palette[Math.floor(shade * palette.length)]! : pick < shirts * (1 - visitors) ? home : away;
}

/** The crowd picture: seated people, nearly all in the home team's colour, with gaps. The same every time. */
function crowdPicture(home: string, away: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'), W = c.width = 1536, H = c.height = 480, x = c.getContext('2d')!;
  const w = W / PEOPLE, h = H / VARIANTS;
  const rnd = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  const skins = ['#d9ab8c', '#c08e6c', '#9b6b4a', '#6b4530'], hair = ['#17120f', '#33231a', '#5a402a', '#8f7350', '#8d8d8f'];
  for (let r = 0; r < VARIANTS; r++) for (let i = 0; i < PEOPLE; i++) {
    const n = r * 97 + i * 7, pick = rnd(n);
    if (pick > 0.93) continue; // an empty seat
    const cx = (i + 0.5 + (rnd(n + 1) - 0.5) * 0.25) * w, base = (r + 1) * h, tall = h * (0.74 + rnd(n + 2) * 0.18), size = w * (0.15 + rnd(n + 3) * 0.02);
    const coat = coatFor(pick / 0.93, rnd(n + 4), home, away);
    const neck = base - tall + size * 2.1, wide = w * (0.34 + rnd(n + 5) * 0.06);
    x.fillStyle = coat;
    x.beginPath(); x.moveTo(cx - wide * 0.5, neck); x.quadraticCurveTo(cx - wide, neck + 3, cx - wide * 1.08, base); x.lineTo(cx + wide * 1.08, base); x.quadraticCurveTo(cx + wide, neck + 3, cx + wide * 0.5, neck); x.fill();
    x.save(); x.clip();
    for (const s of [-1, 1]) { // shoulders and sleeves turn away from the light
      const side = x.createLinearGradient(cx, 0, cx + s * wide * 1.08, 0);
      side.addColorStop(0.5, 'rgba(8,12,22,0)'); side.addColorStop(1, 'rgba(8,12,22,0.5)');
      x.fillStyle = side; x.fillRect(s < 0 ? cx - w : cx, neck - 4, w, h);
    }
    const shade = x.createLinearGradient(0, neck, 0, base); // each row falls into the shade of the one in front
    shade.addColorStop(0, 'rgba(255,255,255,0.05)'); shade.addColorStop(0.35, 'rgba(8,12,22,0.12)'); shade.addColorStop(1, 'rgba(8,12,22,0.72)');
    x.fillStyle = shade; x.fillRect(cx - w, neck - 4, w * 2, h);
    x.fillStyle = 'rgba(8,12,22,0.3)'; x.fillRect(cx - wide * 0.72, neck + 12, 3, h); x.fillRect(cx + wide * 0.72 - 3, neck + 12, 3, h); // arms
    x.restore();
    if (rnd(n + 11) < 0.3) { x.fillStyle = 'rgba(225,232,240,0.5)'; x.fillRect(cx - wide * 0.94, base - h * 0.27, wide * 1.88, 5); }
    const skin = x.fillStyle = skins[Math.floor(rnd(n + 6) ** 1.4 * skins.length)]!;
    const hy = neck - size * 1.05, fx = cx + (rnd(n + 9) - 0.5) * size * 0.5; // heads turn a little
    x.fillRect(cx - size * 0.45, hy + size * 0.6, size * 0.9, size * 0.9); // neck
    x.fillStyle = 'rgba(8,12,22,0.4)'; x.fillRect(cx - size * 0.45, hy + size * 0.95, size * 0.9, size * 0.5);
    x.fillStyle = skin;
    x.beginPath(); x.ellipse(cx, hy, size, size * 1.25, 0, 0, Math.PI * 2); x.fill();
    x.save(); x.clip();
    const round = x.createRadialGradient(fx, hy - size * 0.2, size * 0.3, cx, hy, size * 1.35); // lit from above, darker round the cheeks and jaw
    round.addColorStop(0, 'rgba(255,240,225,0.16)'); round.addColorStop(0.5, 'rgba(20,10,8,0.05)'); round.addColorStop(1, 'rgba(20,10,8,0.6)');
    x.fillStyle = round; x.fillRect(cx - size, hy - size * 1.3, size * 2, size * 2.6);
    x.fillStyle = 'rgba(25,14,10,0.7)';
    for (const s of [-0.38, 0.38]) { x.fillRect(fx + s * size - 1.5, hy - size * 0.02, 3, 2.4); x.fillRect(fx + s * size - 2.4, hy - size * 0.28, 4.8, 1.4); } // eyes and brows
    x.fillStyle = 'rgba(60,24,20,0.5)'; x.fillRect(fx - 1, hy + size * 0.2, 2, size * 0.2); x.fillRect(fx - size * 0.3, hy + size * 0.62, size * 0.6, rnd(n + 10) > 0.6 ? 3.2 : 1.6); // nose and mouth
    x.restore();
    x.fillStyle = rnd(n + 7) > 0.7 ? coat : hair[Math.floor(rnd(n + 8) * hair.length)]!;
    x.beginPath(); x.ellipse(cx, neck - size * 1.5, size * 1.08, size * 0.95, 0, Math.PI, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** White ice with the painted lines, light scratches, and what the boards and lamps would mirror in it, worked out per pixel. */
function iceMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial();
  const col = (c: string) => { const { r, g, b } = new THREE.Color(c); return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`; };
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = `varying vec3 vAt;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vAt = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = `varying vec3 vAt;\n${NOISE_GLSL}\n${ICE_LINES}\n${sh.fragmentShader}`.replace('#include <color_fragment>', `
      vec2 P = vec2(vAt.x, -vAt.z), A = abs(P);
      float red, blue, cr, px = length(fwidth(P));
      icePaint(P, red, blue, cr);
      float broad = noise3(vec3(P * 0.11, 1.0)), near = 1.0 - smoothstep(0.03, 0.2, px);
      float marks = near * (smoothstep(0.74, 0.95, noise3(vec3(P.x * 0.3 + P.y * 0.2, P.y * 7.0 - P.x * 3.0, 3.0))) + smoothstep(0.76, 0.95, noise3(vec3(P.x * 0.2 - P.y * 0.25, P.y * 5.0 + P.x * 6.0, 8.0))));
      vec2 q = A - vec2(${(RINK.halfLength - RINK.cornerRadius).toFixed(1)}, ${(RINK.halfWidth - RINK.cornerRadius).toFixed(1)});
      float edge = ${RINK.cornerRadius.toFixed(1)} - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0);
      vec3 ice = ${col(L.ice)} * (0.93 + 0.1 * broad);
      ice = mix(ice, ${col(L.crease)}, 0.8 * fill(cr));
      ice = mix(ice, ${col(L.blue)}, 0.86 * clamp(blue, 0.0, 1.0));
      ice = mix(ice, ${col(L.red)}, 0.88 * clamp(red, 0.0, 1.0));
      ice = mix(ice, vec3(0.93, 0.96, 1.0), 0.35 * marks + 0.6 * smoothstep(0.9, 0.1, edge + 0.5 * broad));
      ice *= mix(0.66, 1.0, smoothstep(-0.1, 1.6, edge));
      // Follow the mirrored line of sight to the boards, the dark stands, or the lamps in the roof.
      vec3 view = normalize(vAt - cameraPosition), d = vec3(view.x, max(-view.y, 0.01), view.z);
      float t = min((sign(d.x) * ${RINK.halfLength.toFixed(1)} - vAt.x) / d.x, (sign(d.z) * ${RINK.halfWidth.toFixed(1)} - vAt.z) / d.z), h = d.y * t, blur = 0.5 + 0.05 * t;
      vec3 seen = mix(vec3(0.05, 0.07, 0.10), vec3(0.52, 0.55, 0.58), smoothstep(3.5 + blur, 3.5 - blur, h));
      vec2 roof = vAt.xz + d.xz * (${A.bankHeight.toFixed(1)} / d.y);
      seen += vec3(1.5, 1.6, 1.7) * smoothstep(7.0, 1.0, abs(fract(roof.x / 25.0 + 0.5) - 0.5) * 25.0) * smoothstep(48.0, 30.0, abs(roof.y)) * step(abs(roof.x), 90.0) * smoothstep(12.0, 20.0, h);
      float mirror = (0.05 + 0.5 * pow(1.0 - d.y, 4.0)) * (1.0 - 0.6 * broad);
      diffuseColor.rgb = mix(ice, seen, mirror);`);
  };
  return m;
}

/** The crowd picture; after a home win the rows jump, in waves. */
function crowdMaterial(wave: { value: THREE.Vector2 }): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWave = wave;
    sh.vertexShader = `uniform vec2 uWave;\n${sh.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y += uWave.y * 1.3 * abs(sin(uWave.x * 5.5 + (position.x + position.z) * 0.13 + position.y * 2.1));`);
  };
  return m;
}

export default function LowStage() {
  const teamColors = useStore((s) => s.teamColors);
  const parts = useMemo(() => {
    const flat = (color: string | number, extra: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
    const ice = new THREE.ShapeGeometry(new THREE.Shape(roundedRect(RINK.halfLength, RINK.halfWidth, RINK.cornerRadius, 16)));
    ice.rotateX(-Math.PI / 2);
    const wave = { value: new THREE.Vector2() };
    const led = (map: THREE.Texture) => flat('#c8c8c8', { map, side: THREE.DoubleSide });
    const look = {
      ice: { g: ice, m: iceMaterial() },
      boards: { g: boardsGeometry(), m: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }) },
      ads: { g: adsGeometry(), m: new THREE.MeshLambertMaterial({ map: adsTexture(A.ads, true), side: THREE.DoubleSide }) },
      stands: { g: standsGeometry(), m: flat(L.stands, { vertexColors: true, side: THREE.DoubleSide }) },
      crowd: { g: crowdStrips(), m: crowdMaterial(wave) },
      roof: { g: roofGeometry(), m: flat(L.roof, { vertexColors: true, side: THREE.DoubleSide }) },
      lamps: { g: lampGeometry(), m: flat('#ffffff', { fog: false }) },
      upper: { g: upperWallGeometry(), m: upperWallMaterial(A.wall, { ...LOOK.arenas.pro.glow, bowl: 1 }) },
      ribbon: { g: ribbonGeometry(), m: led(ribbonTexture()) },
      screen: { g: new THREE.PlaneGeometry(16.2, 9.2), m: led(scoreboardTexture()) },
      glass: { g: glassGeometry(), m: flat('#d6e8f5', { transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide }) },
    };
    // What the house lights would light, were it not painted in.
    return { ...look, wave, lit: [look.ice.m, look.stands.m, look.crowd.m, look.roof.m, look.lamps.m].map((m) => ({ m, full: m.color.clone() })) };
  }, []);
  useEffect(() => () => Object.values(parts).forEach((p) => { if (!('g' in p)) return; p.g.dispose(); if ('map' in p.m) p.m.map?.dispose(); p.m.dispose(); }), [parts]);
  const sky = useRef<THREE.HemisphereLight>(null);
  useFrame(() => {
    const house = houseLights();
    for (const { m, full } of parts.lit) m.color.copy(full).multiplyScalar(house);
    if (sky.current) sky.current.intensity = L.fill * house;
    parts.wave.value.set(homeWinAge(), prefersReducedMotion() || session.paused ? 0 : homeWinLevel());
  });
  const picture = useMemo(() => { const k = resolveCrowdKits(teamColors); return crowdPicture(k.homeBase, k.awayBase); }, [teamColors]);
  useEffect(() => () => picture.dispose(), [picture]);
  return (
    <>
      <fog attach="fog" args={['#0b111a', 110, 380]} />
      <hemisphereLight ref={sky} args={['#eaf4ff', '#8593a5', L.fill]} />
      <KeyLight intensity={L.key} />
      <directionalLight position={[-70, 38, 30]} intensity={L.rim} color="#c4ddff" />
      <SkaterShadows />
      <IceReflections strength={LOOK.ice.softMirror} />
      <Rink lamp />
      <HomeWin pieces={LOOK.homeWin.confettiLow} screen={parts.screen.m} ribbon={parts.ribbon.m} />
      {/* Never seen: gets the players' shaders compiled with the arena's, while the players are still being sculpted. */}
      {[LOW_MAT, LOW_NUMBER_MAT].map((m) => <mesh key={m.uuid} geometry={parts.lamps.g} material={m} visible={false} />)}
      {(['ice', 'boards', 'ads', 'stands', 'roof', 'lamps', 'upper', 'ribbon', 'glass'] as const).map((k) => <mesh key={k} geometry={parts[k].g} material={parts[k].m} renderOrder={k === 'glass' ? 2 : 0} />)}
      <mesh geometry={parts.crowd.g}><primitive object={parts.crowd.m} attach="material" map={picture} /></mesh>
      <group position={[0, A.bankHeight - 12, 0]}>
        {([[8.45, 0, Math.PI / 2], [-8.45, 0, -Math.PI / 2], [0, 8.45, 0], [0, -8.45, Math.PI]] as const).map(([x, z, ry]) => (
          <mesh key={`${x},${z}`} position={[x, 0, z]} rotation-y={ry} geometry={parts.screen.g} material={parts.screen.m} />
        ))}
      </group>
    </>
  );
}
