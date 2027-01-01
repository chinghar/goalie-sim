import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { digit } from './gear';
import type { GoalieLinks } from './goalieLinks';
import { helmetColor, PANTS, STEEL } from './figure';
import { LOOK } from './look';
import { SKIN_LIGHT, VISOR_GLASS_MAT } from './materials';
import type { Rig } from './rig';
import binUrl from './human/skater.bin?url';
import goalieUrl from './human/skater-goalie.bin?url';
import goalieReliefUrl from './human/skater-goalie-relief.jpg?url';
import paintUrl from './human/skater-paint.webp?url';
import reliefUrl from './human/skater-relief.jpg?url';

// The realistic skater of Medium and High: one body in real clothes, bent by the same joints as the sculpted figure (rig.ts).
// The files are made by scripts/skater (Blender, from the CC0 MakeHuman body). Low never loads this.

type Part = { verts: number; tris: number; p: number; c: number; uv: number; n: number; bi: number; bw: number; i: number };
type Head = { bones: number[]; parts: Part[]; face?: number; faces?: { verts: number; d: number; n: number }[]; visor?: Pick<Part, 'verts' | 'tris' | 'p' | 'i'> };
type Shapes = { near: THREE.BufferGeometry[]; far: THREE.BufferGeometry; visor: THREE.BufferGeometry; inverses: THREE.Matrix4[] };
/** `goalie`: a goalie's jersey and pants, on joints of their own. */
type Body = Shapes & { relief: THREE.Texture; paint: THREE.Texture; goalie: Shapes & { relief: THREE.Texture } };
export type Kit = { base: string; trim: string; accent: string; num: number };
export type Person = { readonly face: number; readonly skin: string; readonly hair: string; readonly eye: string; readonly beard: number };

const H = LOOK.human;
const BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 2.7, 0), 4);

/** Reads skater.bin or skater-goalie.bin, unzipped (web hosts do not compress it, so the file is; layout: scripts/skater/pack.py). */
export function unpack(data: ArrayBuffer): Shapes {
  const size = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size))) as Head, at = 4 + size;
  // Positions are stored as whole numbers, 5000 to a foot; their fourth value is the material.
  const points = (p: Pick<Part, 'verts' | 'p'>) => {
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
  const near = shape(head.parts[0]!), start = head.face ?? 0;
  // Every other face is the same body with the points of its skin and eyes moved.
  const other = ({ verts, d, n }: NonNullable<Head['faces']>[number]) => {
    const g = near.clone(), move = new Int16Array(data, at + d, verts * 3), turn = new Int8Array(data, at + n, verts * 3);
    for (const name of Object.keys(near.attributes)) if (name !== 'position' && name !== 'normal') g.setAttribute(name, near.attributes[name]!); // shared
    g.setIndex(near.index);
    const pos = g.attributes.position!.array, nor = g.attributes.normal!.array;
    for (let i = 0; i < verts; i++) for (let k = 0; k < 3; k++) {
      pos[(start + i) * 3 + k]! += move[i * 3 + k]! / 5000;
      nor[(start + i) * 4 + k] = Math.max(-127, Math.min(127, nor[(start + i) * 4 + k]! + turn[i * 3 + k]!));
    }
    return g;
  };
  const visor = new THREE.BufferGeometry();
  if (head.visor) {
    visor.setAttribute('position', new THREE.BufferAttribute(points(head.visor)[0], 3));
    visor.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at + head.visor.i, head.visor.tris * 3), 1));
    visor.computeVertexNormals();
  }
  return { near: [near, ...(head.faces ?? []).map(other)], far: shape(head.parts[1]!), visor, inverses: Array.from({ length: head.bones.length / 16 }, (_, i) => new THREE.Matrix4().fromArray(head.bones, i * 16)) };
}

let loading: Promise<Body> | undefined, ready: Body | undefined;
const zipped = (url: string) => fetch(url).then((r) => { if (!r.ok) throw new Error(`skater ${r.status}`); return new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); });
const picture = (url: string) => new THREE.TextureLoader().loadAsync(url);
/** Fetches the skater and the goalie's clothes once. Rejects when a file cannot be had; the sculpted figure stays on then. */
export function loadHuman(): Promise<Body> {
  return loading ??= Promise.all([zipped(binUrl), zipped(goalieUrl), picture(reliefUrl), picture(paintUrl), picture(goalieReliefUrl)]).then(([data, suit, relief, paint, folds]) => {
    for (const t of [relief, paint, folds]) t.anisotropy = 4;
    return ready = { ...unpack(data), relief, paint, goalie: { ...unpack(suit), relief: folds } };
  }).catch((e: unknown) => { loading = undefined; throw e; });
}

/** The realistic body, once it is here; undefined on Low, and while the sculpted figure stays on. */
export function useHuman(on: boolean): Body | undefined {
  const [body, setBody] = useState(ready);
  useEffect(() => {
    if (!on || body) return;
    let gone = false;
    loadHuman().then((b) => { if (!gone) setBody(b); }).catch(() => {});
    return () => { gone = true; };
  }, [on, body]);
  return on ? body : undefined;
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
const bands = (v: string, w: string, list: readonly (readonly [number, number])[]) => list.map(([a, b]) => `band(${v}, ${f(a)}, ${f(b)}, ${w})`).join(' + ');
const J = H.jersey, K = H.sock;

function skaterMaterial(body: Pick<Body, 'relief' | 'paint'>, kit: Kit, who: Person, press: Record<'uTop' | 'uLow' | 'uIn', { value: THREE.Vector3 }>, tuck = 0): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, normalMap: body.relief });
  const number = numberMap(kit.num), color = (c: string) => ({ value: new THREE.Color(c) });
  const uniforms = {
    uPaint: { value: body.paint }, uNumber: { value: number }, uBase: color(kit.base), uTrim: color(kit.trim), uAccent: color(kit.accent),
    uShell: color(helmetColor(kit.base)), uPants: color(PANTS), uGlove: color(LOOK.figure.glove), uSteel: color(STEEL), ...press,
    uSkin: color(who.skin), uHair: color(who.hair), uEye: color(who.eye), uBeard: { value: who.beard }, uTuck: { value: tuck },
  };
  mat.userData.dress = (k: Kit) => { uniforms.uBase.value.set(k.base); uniforms.uTrim.value.set(k.trim); uniforms.uAccent.value.set(k.accent); uniforms.uShell.value.set(helmetColor(k.base)); };
  mat.addEventListener('dispose', () => number.dispose());
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = `attribute float aKind; attribute vec4 aCloth; varying float vKind; varying vec4 vCloth; uniform vec3 uTop, uLow, uIn; uniform float uTuck;\n${sh.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vKind = aKind; vCloth = aCloth / 8000.0;')
      // Gloves and shaft press the front of the jersey in, so it never covers them.
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        if (aKind == 1.0) transformed -= objectNormal * 0.1 * smoothstep(-0.6, -0.25, vCloth.y); // the top of the pants stays under the jersey
        if (aKind == 2.0) transformed -= objectNormal * 0.07 * smoothstep(-0.02, 0.16, vCloth.y); // and the top of the socks under the pants
        if (aKind < 0.5) {
          transformed -= objectNormal * uTuck * smoothstep(1.06, 1.24, vCloth.w); // a skater's sleeves end inside the gloves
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
      float edge(float v, float w) { return clamp(v / w * 0.5 + 0.5, 0.0, 1.0); } // w: how much v changes over a pixel
      float band(float v, float a, float b, float w) { return edge(v - a, w) * edge(b - v, w); }\n${sh.fragmentShader}`
      .replace('#include <color_fragment>', `
        vec4 relief = texture2D(normalMap, vNormalMapUv);
        vec3 paint = texture2D(uPaint, vNormalMapUv).rgb, c = vCloth.xyz;
        float is[11]; for (int i = 0; i < 11; i++) is[i] = step(abs(vKind - float(i)), 0.5);
        float skin = is[6], eye = is[10], metal = is[9], woven = is[0] + is[1] + is[2], side = abs(c.z), arm = vCloth.w;
        vec3 vSurf = vec3(gl_FrontFacing ? relief.b : 0.3, 0.0, 0.0); // the inside of the cloth is in shade
        vec3 px = fwidth(c) + 1e-5, dark = vec3(0.012), light = vec3(0.72, 0.75, 0.78), tone = dark;
        float pxArm = fwidth(arm) + 1e-5;
        // Each garment does only its own work: the players fill much of the screen.
        if (is[0] > 0.5) {
          if (!gl_FrontFacing) tone = uBase * (1.0 - smoothstep(-0.5, 0.0, c.y)); // nothing is printed on the inside, and no light reaches down the collar
          else {
            // Jersey: a yoke over the shoulders, stripes at the hem and on the sleeves, a crest, and a number on the back.
            float sleeve = edge(arm - 0.1, pxArm), chest = 1.0 - sleeve, w = max(px.y, px.z);
            float yoke = c.y - ${f(J.yoke)} + side * ${f(J.yokeSlope)}, over = edge(yoke, w);
            float trim = mix(max(over, ${bands('c.y', 'px.y', J.hem)}), max(edge(${f(J.cap)} - arm, pxArm) * over, ${bands('arm', 'pxArm', J.sleeve)}), sleeve);
            float accent = mix(max(band(yoke, -0.035, 0.0, w), ${bands('c.y', 'px.y', J.hemAccent)}), ${bands('arm', 'pxArm', J.sleeveAccent)}, sleeve);
            tone = mix(mix(uBase, uTrim, trim), uAccent, accent);
            if (c.x > 0.0) {
              float cy = c.y - ${f(J.crest)}, shield = max(max(side - 0.2, (side - cy) * 0.72 - 0.02), cy - 0.42 + side * 0.2);
              tone = mix(mix(mix(tone, uTrim, edge(-shield, w) * chest), uAccent, edge(-shield - 0.03, w) * chest), uTrim, edge(-shield - 0.075, w) * chest);
            } else {
              vec2 at = vec2(-c.z, c.y - ${f(J.number)}) / ${f(NUM_FT)} + 0.5;
              float digit = (texture2D(uNumber, vec2(1.0 - at.x, at.y)).r - 0.5) * 0.25, back = chest * step(abs(at.x - 0.5), 0.5) * step(abs(at.y - 0.5), 0.5);
              tone = mix(mix(tone, uAccent, edge(0.024 - digit, w) * back), uTrim, edge(-digit, w) * back);
            }
          }
        } else if (is[1] > 0.5) tone = mix(uPants, uAccent, (band(c.x, -0.075, -0.03, px.x) + band(c.x, 0.03, 0.075, px.x)) * step(0.1, c.z) * edge(0.2 - c.y, px.y));
        else if (is[2] > 0.5) tone = mix(mix(uBase, uTrim, ${bands('c.y', 'px.y', K.trim)}), uAccent, ${bands('c.y', 'px.y', K.accent)});
        else if (is[3] > 0.5) tone = mix(mix(uGlove, light, paint.r), uAccent, paint.g);
        else if (is[4] > 0.5) tone = mix(dark, light, paint.r);
        else if (is[5] > 0.5) tone = mix(uShell, dark, paint.b);
        else if (is[7] > 0.5) tone = uHair * paint.r;
        else if (metal > 0.5) tone = uSteel;
        else if (eye > 0.5) tone = mix(vec3(0.93, 0.89, 0.86) * mix(vec3(1.0), vec3(0.9, 0.55, 0.5), paint.b), uEye, paint.g) * paint.r;
        else if (skin > 0.5) {
          // Skin, and hair growing on it: brows, lashes and as much beard as this player has. From close by single whiskers show.
          tone = uSkin * paint.r * mix(vec3(1.0), vec3(0.86, 0.5, 0.47), paint.b);
          if (paint.g > 0.01) {
            float low = smoothstep(0.03, -0.04, c.y), g = ${f(H.hairGrain[0]!)}, l = ${f(H.hairGrain[1]!)}, near = 1.0 - smoothstep(0.25, 0.9, px.y * l * 2.0 + px.z * g * 0.5), w = 0.5;
            if (near > 0.0) w = mix(0.5, mix(grain(vec3(c.x * 40.0, c.y * g + side * 90.0, side * l)), grain(vec3(c.x * g, c.y * l, c.z * g)), low), near);
            float much = paint.g * mix(1.0, uBeard, low);
            tone = mix(tone, uHair, clamp(much * mix(1.0, 0.45 + 1.1 * w, near * (1.25 - 0.7 * much)), 0.0, 1.0) * mix(0.9, 0.82, low));
          }
          tone = mix(tone, dark, edge(-0.34 - c.y - 0.35 * c.x, px.y)); // below the throat, a dark undershirt
        }
        diffuseColor.rgb = tone;
        diffuseColor.rgb *= mix(vec3(0.2, 0.23, 0.3), vec3(1.0), vSurf.x);`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps
        .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', `vec3 mapN = vec3(relief.rg * 2.0 - 1.0, 0.0); mapN.xy *= 1.0 + ${f(H.folds)} * woven;
          // The knit of the jersey, from close by.
          vec2 knit = vNormalMapUv * ${f(H.knit)}; float seen = (is[0] + is[2]) * (1.0 - smoothstep(0.15, 0.5, fwidth(knit.x) + fwidth(knit.y)));
          if (seen > 0.0) mapN.xy += seen * 0.1 * vec2(cos(knit.x * 6.2832) * sin(knit.y * 6.2832), sin(knit.x * 6.2832) * cos(knit.y * 6.2832));
          mapN.z = sqrt(max(0.05, 1.0 - dot(mapN.xy, mapN.xy)));`))
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = woven * 0.84 + is[3] * 0.52 + is[4] * mix(0.36, 0.6, paint.r) + is[5] * mix(0.24, 0.8, paint.b) + skin * 0.5 + is[7] * 0.5 + is[8] * 0.6 + metal * 0.2 + eye * 0.1;`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <lights_fragment_end>', `${SKIN_LIGHT.replace('skin * vSurf.x', `skin * ${f(H.through)} * vSurf.x`)}\n reflectedLight.indirectSpecular *= vSurf.x; if (!gl_FrontFacing) { reflectedLight.directDiffuse *= vSurf.x; reflectedLight.directSpecular *= vSurf.x; }`)
      // Cloth catches light at its edges, as in materials.ts. It is cheaper than three's own sheen.
      .replace('#include <opaque_fragment>', 'if (gl_FrontFacing) outgoingLight += diffuseColor.rgb * woven * 0.22 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'human';
  return mat;
}

/** The rig's joints in the order the body's weights count them (BONES in scripts/skater/rigpose.py). */
export const jointsOf = (rig: Rig): THREE.Object3D[] => [rig.torso, rig.torsoMesh, rig.helmet, rig.armL.shoulder, rig.armL.elbow, rig.armL.hand, rig.armR.shoulder, rig.armR.elbow, rig.armR.hand,
    rig.legL.hip, rig.legL.knee, rig.legL.ankle, rig.legR.hip, rig.legR.knee, rig.legR.ankle];

const noPress = () => ({ uTop: { value: new THREE.Vector3(0, -99, 0) }, uLow: { value: new THREE.Vector3(0, -99, 0) }, uIn: { value: new THREE.Vector3(-1, 0, 0) } });

/** Puts the realistic body on a rig in place of its sculpted pieces. Returns how to take it off again. */
export function wearHuman(rig: Rig, body: Body, kit: Kit, who: Person): () => void {
  const press = noPress();
  const mat = skaterMaterial(body, kit, who, press, H.tuck), skeleton = new THREE.Skeleton(jointsOf(rig) as unknown as THREE.Bone[], body.inverses);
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

/** The same mesh, drawing only the triangles whose material passes. They follow each other in the file. */
function only(g: THREE.BufferGeometry, kinds: readonly number[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry(), index = g.index!, kind = g.attributes.aKind!;
  for (const name of Object.keys(g.attributes)) out.setAttribute(name, g.attributes[name]!);
  out.setIndex(index);
  out.boundingSphere = BOUNDS;
  let first = index.count, last = 0;
  for (let i = 0; i < index.count; i += 3) if (kinds.includes(kind.getX(index.getX(i)))) { first = Math.min(first, i); last = i + 3; }
  out.setDrawRange(first, last - first);
  return out;
}

export type GoalieSuit = { jersey: THREE.SkinnedMesh; pants: THREE.SkinnedMesh; face: THREE.SkinnedMesh; setDetail: (far: boolean) => void; off: () => void };
/** Dresses a goalie: a draped jersey and padded pants on the joints of goalieLinks.ts in place of its sleeves, hips and neck, and a face inside the mask. Pads, gloves, stick and mask stay as the game sculpts them. */
export function wearGoalie(links: GoalieLinks, body: Body, kit: Kit, who: Person): GoalieSuit {
  const suit = body.goalie, press = noPress(), cloth = skaterMaterial({ relief: suit.relief, paint: body.paint }, kit, who, press), skin = skaterMaterial(body, kit, who, press);
  const bones = [links.torso, links.body[3]!, ...links.arms, links.body[0]!, links.body[1]!];
  const skeleton = new THREE.Skeleton(bones as unknown as THREE.Bone[], suit.inverses);
  // The face keeps its own neck, which stays in the collar while the mask moves (BONES in scripts/skater/rigpose.py: trunk, chest, head).
  const head = new THREE.Skeleton(body.inverses.map((_, i) => (i === 2 ? links.face : i === 1 ? links.chest : links.trunk)) as unknown as THREE.Bone[], body.inverses);
  const wear = (g: THREE.BufferGeometry, mat: THREE.Material, s: THREE.Skeleton) => {
    const m = new THREE.SkinnedMesh(g, mat);
    m.boundingSphere = BOUNDS;
    m.castShadow = m.receiveShadow = true;
    links.group.add(m);
    m.bind(s, new THREE.Matrix4());
    return m;
  };
  const near = [only(suit.near[0]!, [0]), only(suit.near[0]!, [1])] as const, far = [only(suit.far, [0]), only(suit.far, [1])] as const, mug = only(body.near[who.face]!, [6, 10]);
  const jersey = wear(near[0], cloth, skeleton), pants = wear(near[1], cloth, skeleton), face = wear(mug, skin, head), old = [...links.arms, ...links.body];
  for (const m of old) m.layers.disableAll();
  return {
    jersey, pants, face,
    setDetail: (isFar) => { jersey.geometry = (isFar ? far : near)[0]; pants.geometry = (isFar ? far : near)[1]; },
    off: () => {
      for (const m of [jersey, pants, face]) m.removeFromParent();
      skeleton.dispose(); head.dispose(); cloth.dispose(); skin.dispose();
      for (const m of old) m.layers.set(0);
    },
  };
}
