import * as THREE from 'three';
import { digit } from './gear';
import { helmetColor, PANTS, STEEL } from './figure';
import { LOOK } from './look';
import { SKIN_LIGHT, VISOR_GLASS_MAT } from './materials';
import type { Rig } from './rig';
import binUrl from './human/skater.bin?url';
import paintUrl from './human/skater-paint.webp?url';
import reliefUrl from './human/skater-relief.jpg?url';

// The realistic skater of Medium and High: one body in real clothes, bent by the same joints as the sculpted figure (rig.ts).
// The files are made by scripts/skater (Blender, from the CC0 MakeHuman body). Low never loads this.

type Part = { verts: number; tris: number; p: number; c: number; uv: number; n: number; bi: number; bw: number; i: number };
type Head = { bones: number[]; parts: Part[]; face: number; faces: { verts: number; d: number; n: number }[]; visor: Pick<Part, 'verts' | 'tris' | 'p' | 'i'> };
type Body = { near: THREE.BufferGeometry[]; far: THREE.BufferGeometry; visor: THREE.BufferGeometry; inverses: THREE.Matrix4[]; relief: THREE.Texture; paint: THREE.Texture };
export type Kit = { base: string; trim: string; accent: string; num: number };
export type Person = (typeof LOOK.human.people)[number];

const H = LOOK.human;
const BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 2.7, 0), 4);

/** Reads skater.bin, unzipped (web hosts do not compress it, so the file is; layout: scripts/skater/finish.py). */
export function unpack(data: ArrayBuffer): Omit<Body, 'relief' | 'paint'> {
  const size = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))) as Head, at = 4 + size;
  // Positions are stored as whole numbers, 5000 to a foot; their fourth value is the material.
  const points = (p: Part | Head['visor']) => {
    const raw = new Int16Array(data, at + p.p, p.verts * 4), out = new Float32Array(p.verts * 3), kind = new Float32Array(p.verts);
    for (let i = 0; i < p.verts; i++) { for (let k = 0; k < 3; k++) out[i * 3 + k] = raw[i * 4 + k]! / 5000; kind[i] = raw[i * 4 + 3]!; }
    return [out, kind] as const;
  };
  const shape = (p: Part) => {
    const g = new THREE.BufferGeometry(), [pos, kind] = points(p), n = p.verts * 4;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(data, at + p.n, n), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(data, at + p.uv, p.verts * 2), 2, true));
    g.setAttribute('aCloth', new THREE.BufferAttribute(new Int16Array(data, at + p.c, n), 4));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(data, at + p.bi, n), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(data, at + p.bw, n), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at + p.i, p.tris * 3), 1));
    g.boundingSphere = BOUNDS;
    return g;
  };
  const near = shape(head.parts[0]!);
  // Every other face is the same body with the points of its skin and eyes moved.
  const other = ({ verts, d, n }: Head['faces'][number]) => {
    const g = near.clone(), move = new Int16Array(data, at + d, verts * 3), turn = new Int8Array(data, at + n, verts * 3);
    for (const name of Object.keys(near.attributes)) if (name !== 'position' && name !== 'normal') g.setAttribute(name, near.attributes[name]!); // shared
    g.setIndex(near.index);
    const pos = g.attributes.position!.array, nor = g.attributes.normal!.array;
    for (let i = 0; i < verts; i++) for (let k = 0; k < 3; k++) {
      pos[(head.face + i) * 3 + k]! += move[i * 3 + k]! / 5000;
      nor[(head.face + i) * 4 + k] = Math.max(-127, Math.min(127, nor[(head.face + i) * 4 + k]! + turn[i * 3 + k]!));
    }
    return g;
  };
  const visor = new THREE.BufferGeometry();
  visor.setAttribute('position', new THREE.BufferAttribute(points(head.visor)[0], 3));
  visor.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at + head.visor.i, head.visor.tris * 3), 1));
  visor.computeVertexNormals();
  return { near: [near, ...head.faces.map(other)], far: shape(head.parts[1]!), visor, inverses: Array.from({ length: head.bones.length / 16 }, (_, i) => new THREE.Matrix4().fromArray(head.bones, i * 16)) };
}

let loading: Promise<Body> | undefined;
/** Fetches the skater once. Rejects when a file cannot be had; the sculpted figure stays on then. */
export function loadHuman(): Promise<Body> {
  return loading ??= Promise.all([
    fetch(binUrl).then((r) => { if (!r.ok) throw new Error(`skater ${r.status}`); return new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }),
    new THREE.TextureLoader().loadAsync(reliefUrl), new THREE.TextureLoader().loadAsync(paintUrl),
  ]).then(([data, relief, paint]) => {
    for (const t of [relief, paint]) t.anisotropy = 4;
    return { ...unpack(data), relief, paint };
  }).catch((e: unknown) => { loading = undefined; throw e; });
}

const NUM = 96, NUM_FT = 1; // texture size of a back number, and the width of jersey it covers
/** Distance to a back number's edge, so it stays sharp at any size. */
function numberMap(num: number): THREE.DataTexture {
  const s = String(num), at = s.length > 1 ? [-0.175, 0.175] : [0], data = new Uint8Array(NUM * NUM);
  const digits = at.map((z, i) => digit(s[i]!, z, 0, 0.135, 0.235, 0.042));
  for (let j = 0, i = 0; j < NUM; j++) for (let k = 0; k < NUM; k++, i++) {
    const z = ((k + 0.5) / NUM - 0.5) * NUM_FT, y = ((j + 0.5) / NUM - 0.5) * NUM_FT;
    data[i] = Math.max(0, Math.min(255, 128 + 1020 * Math.min(...digits.map((d) => d(-1, y, z)))));
  }
  const t = new THREE.DataTexture(data, NUM, NUM, THREE.RedFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const f = (v: number) => v.toFixed(4);
const bands = (v: string, list: readonly (readonly [number, number])[]) => list.map(([a, b]) => `band(${v}, ${f(a)}, ${f(b)})`).join(' + ');
const J = H.jersey, K = H.sock;

function skaterMaterial(body: Body, kit: Kit, who: Person, press: Record<'uTop' | 'uLow' | 'uIn', { value: THREE.Vector3 }>): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, normalMap: body.relief, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color('#c8e2ff') });
  const number = numberMap(kit.num), color = (c: string) => ({ value: new THREE.Color(c) });
  const uniforms = {
    uPaint: { value: body.paint }, uNumber: { value: number }, uBase: color(kit.base), uTrim: color(kit.trim), uAccent: color(kit.accent),
    uShell: color(helmetColor(kit.base)), uPants: color(PANTS), uGlove: color(LOOK.figure.glove), uSteel: color(STEEL), ...press,
    uSkin: color(who.skin), uHair: color(who.hair), uEye: color(who.eye), uBeard: { value: who.beard },
  };
  mat.userData.dress = (k: Kit) => { uniforms.uBase.value.set(k.base); uniforms.uTrim.value.set(k.trim); uniforms.uAccent.value.set(k.accent); uniforms.uShell.value.set(helmetColor(k.base)); };
  mat.addEventListener('dispose', () => number.dispose());
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = `attribute float aKind; attribute vec4 aCloth; varying float vKind; varying vec4 vCloth; uniform vec3 uTop, uLow, uIn;\n${sh.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vKind = aKind; vCloth = aCloth / 8000.0;')
      // Gloves and shaft press the front of the jersey in, so it never covers them.
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        if (aKind == 1.0) transformed -= objectNormal * 0.1 * smoothstep(-0.6, -0.25, vCloth.y); // the top of the pants stays under the jersey
        if (aKind == 2.0) transformed -= objectNormal * 0.07 * smoothstep(-0.02, 0.16, vCloth.y); // and the top of the socks under the pants
        if (aKind < 0.5) {
          vec3 p = transformed - uTop, rod = uLow - uTop, flatP = p - uIn * dot(p, uIn), flatRod = rod - uIn * dot(rod, uIn);
          float t = clamp(dot(flatP, flatRod) / max(dot(flatRod, flatRod), 1e-4), -0.3, 1.0);
          vec3 off = flatP - flatRod * t;
          float need = dot(rod * t, uIn) + ${f(H.press)} - 4.0 * dot(off, off);
          transformed += uIn * clamp(need - dot(p, uIn), 0.0, 0.5) * (1.0 - smoothstep(0.0, 0.15, vCloth.w)) * smoothstep(-0.75, -0.45, vCloth.y); // the hem hangs over the pants
        }`);
    sh.fragmentShader = `varying float vKind; varying vec4 vCloth;
      uniform sampler2D uPaint, uNumber; uniform vec3 uBase, uTrim, uAccent, uShell, uPants, uGlove, uSteel, uSkin, uHair, uEye; uniform float uBeard;
      float speck(vec3 p) { p = fract(p * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float grain(vec3 p) { vec3 i = floor(p), t = fract(p); t = t * t * (3.0 - 2.0 * t); vec2 o = vec2(0.0, 1.0);
        return mix(mix(mix(speck(i), speck(i + o.yxx), t.x), mix(speck(i + o.xyx), speck(i + o.yyx), t.x), t.y), mix(mix(speck(i + o.xxy), speck(i + o.yxy), t.x), mix(speck(i + o.xyy), speck(i + 1.0), t.x), t.y), t.z); }
      float edge(float v) { float w = fwidth(v) * 0.75 + 1e-5; return smoothstep(-w, w, v); }
      float band(float v, float a, float b) { return edge(v - a) * edge(b - v); }\n${sh.fragmentShader}`
      .replace('#include <color_fragment>', `
        vec4 relief = texture2D(normalMap, vNormalMapUv);
        vec3 paint = texture2D(uPaint, vNormalMapUv).rgb, c = vCloth.xyz;
        float is[11]; for (int i = 0; i < 11; i++) is[i] = step(abs(vKind - float(i)), 0.5);
        float skin = is[6], eye = is[10], metal = is[9], woven = is[0] + is[1] + is[2], side = abs(c.z), arm = vCloth.w;
        vec3 vSurf = vec3(gl_FrontFacing ? relief.b : 0.3, 0.0, 0.0); // the inside of the cloth is in shade
        // Jersey: a yoke over the shoulders, stripes at the hem and on the sleeves, a crest, and a number on the back.
        float sleeve = edge(arm - 0.1), chest = 1.0 - sleeve;
        float yoke = c.y - ${f(J.yoke)} + side * ${f(J.yokeSlope)};
        float trim = mix(max(edge(yoke), ${bands('c.y', J.hem)}), max(edge(${f(J.cap)} - arm), ${bands('arm', J.sleeve)}), sleeve);
        float accent = mix(max(band(yoke, -0.035, 0.0), ${bands('c.y', J.hemAccent)}), ${bands('arm', J.sleeveAccent)}, sleeve);
        float cy = c.y - ${f(J.crest)}, shield = max(max(side - 0.2, (side - cy) * 0.72 - 0.02), cy - 0.42 + side * 0.2), front = step(0.0, c.x) * chest;
        vec3 shirt = mix(mix(uBase, uTrim, trim), uAccent, accent);
        shirt = mix(mix(mix(shirt, uTrim, edge(-shield) * front), uAccent, edge(-shield - 0.03) * front), uTrim, edge(-shield - 0.075) * front);
        vec2 at = vec2(-c.z, c.y - ${f(J.number)}) / ${f(NUM_FT)} + 0.5;
        float digit = (texture2D(uNumber, vec2(1.0 - at.x, at.y)).r - 0.5) * 0.25, back = step(c.x, 0.0) * chest * step(abs(at.x - 0.5), 0.5) * step(abs(at.y - 0.5), 0.5);
        shirt = mix(mix(shirt, uAccent, edge(0.024 - digit) * back), uTrim, edge(-digit) * back);
        if (!gl_FrontFacing) shirt = uBase; // nothing is printed on the inside
        vec3 sock = mix(mix(uBase, uTrim, ${bands('c.y', K.trim)}), uAccent, ${bands('c.y', K.accent)});
        vec3 pants = mix(uPants, uAccent, (band(c.x, -0.075, -0.03) + band(c.x, 0.03, 0.075)) * step(0.1, c.z) * edge(0.2 - c.y));
        // Skin, and hair growing on it: brows, lashes and as much beard as this player has. From close by single whiskers show.
        vec3 face = uSkin * paint.r * mix(vec3(1.0), vec3(0.86, 0.5, 0.47), paint.b);
        if (skin * paint.g > 0.01) {
          float low = smoothstep(0.03, -0.04, c.y), g = ${f(H.hairGrain[0]!)}, l = ${f(H.hairGrain[1]!)}, near = 1.0 - smoothstep(0.25, 0.9, fwidth(c.y) * l * 2.0 + fwidth(c.z) * g * 0.5);
          float w = mix(0.5, mix(grain(vec3(c.x * 40.0, c.y * g + side * 90.0, side * l)), grain(vec3(c.x * g, c.y * l, c.z * g)), low), near);
          float much = paint.g * mix(1.0, uBeard, low);
          face = mix(face, uHair, clamp(much * mix(1.0, 0.45 + 1.1 * w, near * (1.25 - 0.7 * much)), 0.0, 1.0) * mix(0.9, 0.82, low));
        }
        vec3 iris = mix(vec3(0.93, 0.89, 0.86) * mix(vec3(1.0), vec3(0.9, 0.55, 0.5), paint.b), uEye, paint.g) * paint.r;
        // Below the throat the skin wears a dark undershirt.
        vec3 dark = vec3(0.012), light = vec3(0.72, 0.75, 0.78);
        diffuseColor.rgb = is[0] * shirt + is[1] * pants + is[2] * sock + is[3] * mix(mix(uGlove, light, paint.r), uAccent, paint.g)
          + is[4] * mix(dark, light, paint.r) + is[5] * mix(uShell, dark, paint.b) + skin * mix(face, dark, edge(-0.34 - c.y - 0.35 * c.x)) + is[7] * uHair * paint.r + eye * iris + is[8] * dark + is[9] * uSteel;
        diffuseColor.rgb *= mix(vec3(0.2, 0.23, 0.3), vec3(1.0), vSurf.x);`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps
        .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', `vec3 mapN = vec3(relief.rg * 2.0 - 1.0, 0.0); mapN.xy *= 1.0 + ${f(H.folds)} * woven;
          // The knit of the jersey, from close by.
          vec2 knit = vNormalMapUv * ${f(H.knit)}; float seen = (is[0] + is[2]) * (1.0 - smoothstep(0.15, 0.5, fwidth(knit.x) + fwidth(knit.y)));
          mapN.xy += seen * 0.1 * vec2(cos(knit.x * 6.2832) * sin(knit.y * 6.2832), sin(knit.x * 6.2832) * cos(knit.y * 6.2832));
          mapN.z = sqrt(max(0.05, 1.0 - dot(mapN.xy, mapN.xy)));`))
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = woven * 0.84 + is[3] * 0.52 + is[4] * mix(0.36, 0.6, paint.r) + is[5] * mix(0.24, 0.8, paint.b) + skin * 0.5 + is[7] * 0.5 + is[8] * 0.6 + metal * 0.2 + eye * 0.1;`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.sheenColor *= woven;')
      .replace('#include <lights_fragment_end>', `${SKIN_LIGHT.replace('skin * vSurf.x', `skin * ${f(H.through)} * vSurf.x`)}\n reflectedLight.indirectSpecular *= vSurf.x;`);
  };
  mat.customProgramCacheKey = () => 'human';
  return mat;
}

/** The rig's joints in the order the body's weights count them (BONES in scripts/skater/rigpose.py). */
export const jointsOf = (rig: Rig): THREE.Object3D[] => [rig.torso, rig.torsoMesh, rig.helmet, rig.armL.shoulder, rig.armL.elbow, rig.armL.hand, rig.armR.shoulder, rig.armR.elbow, rig.armR.hand,
    rig.legL.hip, rig.legL.knee, rig.legL.ankle, rig.legR.hip, rig.legR.knee, rig.legR.ankle];

/** Puts the realistic body on a rig in place of its sculpted pieces. Returns how to take it off again. */
export function wearHuman(rig: Rig, body: Body, kit: Kit, who: Person): () => void {
  const press = { uTop: { value: new THREE.Vector3(0, -99, 0) }, uLow: { value: new THREE.Vector3(0, -99, 0) }, uIn: { value: new THREE.Vector3(-1, 0, 0) } };
  const mat = skaterMaterial(body, kit, who, press), skeleton = new THREE.Skeleton(jointsOf(rig) as unknown as THREE.Bone[], body.inverses);
  const mesh = new THREE.SkinnedMesh(body.near[who.face]!, mat), visor = new THREE.Mesh(body.visor, VISOR_GLASS_MAT);
  mesh.boundingSphere = BOUNDS;
  mesh.castShadow = mesh.receiveShadow = true;
  rig.root.add(mesh);
  mesh.bind(skeleton, new THREE.Matrix4());
  for (const m of rig.meshes) { m.layers.disableAll(); }
  rig.helmet.add(visor);
  rig.human = { mesh, near: body.near[who.face]!, far: body.far, press, dress: mat.userData.dress as (k: Kit) => void };
  return () => {
    mesh.removeFromParent(); visor.removeFromParent(); skeleton.dispose(); mat.dispose();
    for (const m of rig.meshes) m.layers.set(0);
    rig.human = undefined;
  };
}
