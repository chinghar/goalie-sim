import * as THREE from 'three';
import { RINK } from '../../sim/config';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, merge, tint, type Piece } from '../gear';
import { LOOK, type ArenaPreset } from '../look';

// Pure arena geometry builders: no DOM or WebGL, so they run in Node tests.
// Three coordinates: x along the rink, y up, z across (the ring's second axis).

const A = LOOK.arena;
const S = LOOK.stands;
export type Pt = { x: number; z: number; nx: number; nz: number };
export type Seg = { a: Pt; b: Pt; gap: boolean; block: number; straight: boolean };

/** Walk the rink outline (counter-clockwise), alternating block/gap pieces along the straights. */
export function ring(block: number, gap: number): Seg[] {
  const { halfLength: hl, halfWidth: hw, cornerRadius: r } = RINK;
  const c = hl - r, d = hw - r, N = 10;
  const centres = [[c, d], [-c, d], [-c, -d], [c, -d]];
  const arcs = centres.map(([cx, cz], k) => Array.from({ length: N + 1 }, (_, i): Pt => {
    const t = ((k + i / N) * Math.PI) / 2;
    const nx = Math.cos(t), nz = Math.sin(t);
    return { x: cx + r * nx, z: cz + r * nz, nx, nz };
  }));
  const segs: Seg[] = [];
  let id = 0;
  arcs.forEach((arc, k) => {
    for (let i = 0; i < N; i++) segs.push({ a: arc[i], b: arc[i + 1], gap: false, block: -1, straight: false });
    const p0 = arc[N], p1 = arcs[(k + 1) % 4][0];
    const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    const at = (s: number): Pt => { const t = s / len; return { x: p0.x + (p1.x - p0.x) * t, z: p0.z + (p1.z - p0.z) * t, nx: p0.nx, nz: p0.nz }; };
    for (let s = 0; s < len;) {
      const e = Math.min(s + block, len);
      segs.push({ a: at(s), b: at(e), gap: false, block: id++, straight: true });
      if (e >= len) break;
      const g = Math.min(e + gap, len);
      segs.push({ a: at(e), b: at(g), gap: true, block: -1, straight: true });
      s = g;
    }
  });
  return segs;
}

type H = number | ((p: Pt) => number);
type Face = { o0: number; h0: H; o1: number; h1: H; color: (s: Seg) => string | null };
const val = (h: H, p: Pt) => (typeof h === 'number' ? h : h(p));

/** Sweep faces (offset, height) along the ring into one vertex-colored geometry. */
function sweep(segs: Seg[], faces: Face[]): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  const c = new THREE.Color();
  const v = (p: Pt, o: number, h: number) => pos.push(p.x + p.nx * o, h, p.z + p.nz * o);
  for (const s of segs) {
    for (const f of faces) {
      const color = f.color(s);
      if (!color) continue;
      c.set(color);
      v(s.a, f.o0, val(f.h0, s.a)); v(s.b, f.o0, val(f.h0, s.b)); v(s.b, f.o1, val(f.h1, s.b));
      v(s.a, f.o0, val(f.h0, s.a)); v(s.b, f.o1, val(f.h1, s.b)); v(s.a, f.o1, val(f.h1, s.a));
      for (let i = 0; i < 6; i++) col.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

const all = (color: string) => () => color;
/** 0 along the sides, 1 around the ends and corners: how far a point is behind a goal. */
const endness = (p: Pt) => Math.min(1, Math.max(0, (Math.abs(p.x) - (RINK.halfLength - RINK.cornerRadius)) / RINK.cornerRadius));
const glassTop = (p: Pt) => RINK.glassHeight + (A.endGlassHeight - RINK.glassHeight) * endness(p);
const bT = RINK.boardHeight;

/** White boards with yellow kick plate, cap rail, and the glass stanchions. */
export function boardsGeometry(A: ArenaPreset['colors'] = LOOK.arena): THREE.BufferGeometry {
  const bs = ring(A.boardBlockFt, A.boardGapFt);
  const wall = sweep(bs, [
    { o0: 0, h0: 0, o1: 0, h1: bT, color: all(A.boards) },
    { o0: 0.6, h0: 0, o1: 0.6, h1: bT, color: all(A.boards) },
    { o0: -0.03, h0: 0, o1: -0.03, h1: 0.9, color: all(A.kick) },
    { o0: -0.15, h0: bT, o1: -0.15, h1: bT + 0.12, color: all(A.cap) },
    { o0: -0.15, h0: bT + 0.12, o1: 0.75, h1: bT + 0.12, color: all(A.cap) },
  ]);
  const gs = ring(A.glassBlockFt, A.stanchionFt);
  const post = (s: Seg) => (s.gap ? A.stanchion : null);
  const posts = sweep(gs, [
    { o0: 0.05, h0: bT, o1: 0.05, h1: glassTop, color: post },
    { o0: 0.4, h0: bT, o1: 0.4, h1: glassTop, color: post },
    { o0: 0.05, h0: glassTop, o1: 0.4, h1: glassTop, color: post },
  ]);
  return mergeGeometries([wall, posts]);
}

/** A band around the whole rink, facing the ice. `uv.x` counts repeats of `unitFt` (a whole number in one lap), `uv.y` is 0..1. */
export function strip(offset: number, h0: number, h1: number, unitFt: number): THREE.BufferGeometry {
  const segs = ring(6, 0).filter((s) => s.a.x !== s.b.x || s.a.z !== s.b.z);
  const at = (p: Pt) => [p.x + p.nx * offset, p.z + p.nz * offset] as const;
  const len = segs.map((s) => { const a = at(s.a), b = at(s.b); return Math.hypot(b[0] - a[0], b[1] - a[1]); });
  const lap = len.reduce((x, y) => x + y, 0), scale = Math.round(lap / unitFt) / lap;
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  let u = 0;
  segs.forEach((s, i) => {
    for (const [p, d] of [[s.a, u], [s.b, u + len[i]!]] as const) {
      const [x, z] = at(p);
      for (const [h, v] of [[h0, 0], [h1, 1]] as const) { pos.push(x, h, z); nor.push(-p.nx, 0, -p.nz); uv.push(d * scale, v); }
    }
    u += len[i]!;
    const o = i * 4;
    idx.push(o, o + 1, o + 3, o, o + 3, o + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
/** Ad strip on the boards: one repeat is ADS_FT feet. */
export const adsGeometry = () => strip(-0.035, 1.12, 3.3, ADS_FT);
export const ADS_FT = 104;
const BOWL_TOP = () => rowTop(S.rows - 1);
/** LED ribbon under the suites. */
export const RIBBON_FT = 90;
export const ribbonGeometry = () => strip(rowOffset(S.rows) + S.concourseDepth - 0.5, BOWL_TOP() + 7.8, BOWL_TOP() + 9.5, RIBBON_FT);
/** Everything behind and above the last row, up to the roof: concourse, suites, upper wall. One repeat is one suite. */
export const SUITE_FT = 14;
export const upperWallGeometry = () => strip(rowOffset(S.rows) + S.concourseDepth - 0.2, BOWL_TOP(), A.roofHeight, SUITE_FT);

/** Clear glass panels between the stanchions, from the cap rail up. */
export function glassGeometry(): THREE.BufferGeometry {
  return sweep(ring(A.glassBlockFt, A.stanchionFt), [
    { o0: 0.2, h0: bT + 0.12, o1: 0.2, h1: glassTop, color: (s) => (s.gap ? null : A.glass) },
    // Polished edges, seen green and brighter than the panel.
    { o0: 0.17, h0: glassTop, o1: 0.23, h1: glassTop, color: () => '#9fe0cf' },
    { o0: 0.17, h0: (p) => glassTop(p) - 0.05, o1: 0.17, h1: glassTop, color: () => '#9fe0cf' },
  ]);
}

/** Netting above the glass behind the goals (zero height along the sides). */
export function nettingGeometry(): THREE.BufferGeometry {
  return sweep(ring(A.glassBlockFt, A.stanchionFt), [
    { o0: 0.2, h0: glassTop, o1: 0.2, h1: (p) => glassTop(p) + A.netHeight * endness(p), color: all(A.netting) },
  ]);
}

/** Row top height for stand row i (0 = nearest the ice). */
export const rowTop = (i: number) => S.firstRowHeight + i * S.rowRise;
export const rowOffset = (i: number) => S.firstRowOffset + i * S.rowDepth;

/** Tiered rows on all four sides, aisles, and the dark upper concourse and back wall. */
export function standsGeometry(A: ArenaPreset['colors'] = LOOK.arena): THREE.BufferGeometry {
  const segs = ring(S.aisleEveryFt, S.aisleWidthFt);
  const faces: Face[] = [];
  for (let i = 0; i < S.rows; i++) {
    const seat = i % 2 ? A.seatB : A.seatA;
    const pick = (s: Seg, c: string) => (s.gap ? A.aisle : c);
    faces.push(
      { o0: rowOffset(i), h0: i ? rowTop(i - 1) : 0, o1: rowOffset(i), h1: rowTop(i), color: (s) => pick(s, tint(seat, 0.5)) },
      { o0: rowOffset(i) - 0.02, h0: rowTop(i) - 0.14, o1: rowOffset(i) - 0.02, h1: rowTop(i), color: (s) => (s.gap ? '#c9b98a' : null) }, // lit step edge
      { o0: rowOffset(i), h0: rowTop(i), o1: rowOffset(i + 1), h1: rowTop(i), color: (s) => pick(s, A.riser) },
    );
  }
  const top = rowTop(S.rows - 1), back = rowOffset(S.rows) + S.concourseDepth;
  faces.push(
    { o0: rowOffset(S.rows), h0: top, o1: back, h1: top, color: all(A.concourse) },
    { o0: back, h0: top, o1: back, h1: top + S.wallHeight, color: all(A.wall) },
    // Rail along the concourse.
    { o0: rowOffset(S.rows) - 0.1, h0: top + 3.3, o1: rowOffset(S.rows) - 0.1, h1: top + 3.45, color: all('#7d8894') },
  );
  return sweep(segs, faces);
}

/** Square steel member from a to b. */
const beam = (a: readonly [number, number, number], b: readonly [number, number, number], t: number, color: string): Piece => {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
  const g = new THREE.BoxGeometry(t, t, len);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return { g, color };
};

/** Roof deck on purlins, open steel trusses, catwalks, ducts, speaker clusters, light housings, benches and the scoreboard frame. */
export function roofGeometry(A: ArenaPreset['colors'] = LOOK.arena): THREE.BufferGeometry {
  const out = rowOffset(S.rows) + S.concourseDepth;
  const outline = ring(1e9, 0).map((s) => new THREE.Vector2(s.a.x + s.a.nx * out, s.a.z + s.a.nz * out));
  const slab = new THREE.ShapeGeometry(new THREE.Shape(outline));
  slab.rotateX(-Math.PI / 2);
  slab.translate(0, A.roofHeight, 0);
  const pieces: Piece[] = [{ g: slab, color: A.roof }];
  const steel = '#55606e', dark = '#20262e', y1 = A.roofHeight - 0.8, y0 = y1 - 5.2;
  for (let z = -84; z <= 84; z += 7) pieces.push(box(258, 0.5, 0.35, 0, A.roofHeight - 0.35, z, tint(steel, 0.6)));
  // Trusses: two top chords, one bottom chord, zigzag webs between them.
  for (const x of [-100, -66, -33, 0, 33, 66, 100]) {
    const half = Math.abs(x) > 90 ? 70 : 84;
    for (const dx of [-1.6, 1.6]) pieces.push(box(0.5, 0.5, half * 2, x + dx, y1, 0, steel));
    pieces.push(box(0.6, 0.6, half * 2, x, y0, 0, steel));
    for (let z = -half; z < half; z += 7) for (const dx of [-1.6, 1.6]) {
      pieces.push(beam([x + dx, y1, z], [x, y0, z + 3.5], 0.28, steel), beam([x, y0, z + 3.5], [x + dx, y1, z + 7], 0.28, steel));
    }
  }
  // Catwalks with rails, and air ducts.
  for (const z of [-46, 46]) {
    pieces.push(box(210, 0.25, 3.2, 0, y0 + 0.5, z, tint(steel, 0.7)));
    for (const dz of [-1.6, 1.6]) for (const h of [1.8, 3.2]) pieces.push(box(210, 0.12, 0.12, 0, y0 + h, z + dz, steel));
    for (let x = -105; x <= 105; x += 10) for (const dz of [-1.6, 1.6]) pieces.push(box(0.12, 3.2, 0.12, x, y0 + 1.8, z + dz, steel));
  }
  for (const z of [-62, 62]) {
    const duct = new THREE.CylinderGeometry(1.9, 1.9, 200, 16);
    duct.rotateZ(Math.PI / 2);
    duct.translate(0, y0 + 1.6, z);
    pieces.push({ g: duct, color: '#8b95a1' });
    for (let x = -90; x <= 90; x += 20) {
      const ringG = new THREE.CylinderGeometry(2.05, 2.05, 0.5, 16);
      ringG.rotateZ(Math.PI / 2);
      ringG.translate(x, y0 + 1.6, z);
      pieces.push({ g: ringG, color: '#69737f' });
    }
  }
  // Curved line-array speakers.
  for (const x of [-52, 0, 52]) for (const s of [-1, 1]) {
    pieces.push(box(0.15, 6, 0.15, x, y0 - 0.5, s * 27, dark));
    for (let k = 0; k < 7; k++) {
      const piece = box(4, 0.95, 1.7, 0, 0, 0, dark);
      piece.g.rotateX(s * (0.06 + k * 0.085));
      piece.g.translate(x, y0 - 3 - k * 0.98, s * (27 - 0.03 * k * k));
      pieces.push(piece);
    }
  }
  // Light rows: rail, hangers and one housing per lamp cluster (the lamps themselves are lampGeometry).
  for (const x of A.bankXs) {
    pieces.push(box(0.5, 0.5, A.bankLength + 1, x, A.bankHeight + 0.9, 0, dark));
    for (const hz of [-28, 0, 28]) pieces.push(box(0.16, A.roofHeight - A.bankHeight - 1, 0.16, x, (A.roofHeight + A.bankHeight) * 0.5, hz, dark));
    for (const pz of podZs(A)) pieces.push(box(3.1, 0.55, 5.6, x, A.bankHeight + 0.42, pz, dark));
  }
  // Recessed team benches (z = +44.5) and penalty boxes (z = -44.5) near center ice
  for (const bz of [-44.6, 44.6]) {
    const s = Math.sign(bz);
    pieces.push(box(44, 3.4, 0.4, 0, 1.7, bz + s * 2.2, '#141c27')); // bench back wall
    pieces.push(box(42, 0.45, 1.4, 0, 1.6, bz + s * 1.1, '#263448')); // players bench seat
    for (const bx of [-22, -2, 2, 22]) {
      pieces.push(box(0.35, 3.6, 3.5, bx, 1.8, bz + s * 0.3, '#1e2938')); // bench / penalty box dividers
    }
  }
  // Scoreboard: core, tapered crown and skirt, corner posts framing the four screens, winch cables.
  const sb = A.bankHeight - 12;
  pieces.push(box(16.6, 9.4, 16.6, 0, sb, 0, A.scoreboard));
  for (const s of [-1, 1]) {
    const cone = new THREE.CylinderGeometry(s > 0 ? 8.4 : 12.9, s > 0 ? 12.9 : 9.4, 2.4, 4, 1);
    cone.rotateY(Math.PI / 4);
    cone.translate(0, sb + s * 6.9, 0);
    pieces.push({ g: cone.toNonIndexed(), color: dark });
    pieces.at(-1)!.g.computeVertexNormals();
    for (const t of [-1, 1]) pieces.push(box(0.9, 10.4, 0.9, s * 8.6, sb, t * 8.6, steel));
  }
  for (const sx of [-6, 6]) for (const sz of [-6, 6]) pieces.push(box(0.14, 9, 0.14, sx, sb + 12, sz, dark));
  return merge(pieces);
}

const podZs = (A: ArenaPreset['colors']) => Array.from({ length: 6 }, (_, i) => (i / 5 - 0.5) * A.bankLength * 0.84);
/** The lamps: six small lenses per housing, facing down. */
export function lampGeometry(A: ArenaPreset['colors'] = LOOK.arena): THREE.BufferGeometry {
  const pieces: Piece[] = [];
  for (const x of A.bankXs) for (const pz of podZs(A)) for (const dx of [-0.75, 0.75]) for (const dz of [-1.75, 0, 1.75]) {
    pieces.push(box(1.15, 0.12, 1.35, x + dx, A.bankHeight + 0.1, pz + dz, A.bank));
  }
  return merge(pieces);
}

/** Light shafts under the lamp rows. `uv.y` runs from 0 at the lamp to 1 at the ice. */
export function beamGeometry(A: ArenaPreset['colors'] = LOOK.arena): THREE.BufferGeometry {
  const h = A.bankHeight - 3;
  return mergeGeometries(A.bankXs.flatMap((x) => [-22, 0, 22].map((z) => {
    const g = new THREE.CylinderGeometry(1.4, 9.5, h, 24, 1, true);
    g.translate(x * 1.03, h / 2 + 3, z * 1.15);
    const uv = g.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    return g;
  })));
}
