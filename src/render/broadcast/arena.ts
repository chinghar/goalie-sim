import * as THREE from 'three';
import { RINK } from '../../sim/config';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, merge, type Piece } from '../gear';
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

/** White boards with yellow kick plate, plain ad blocks, cap rail, and the dark glass stanchions. */
export function boardsGeometry(A: ArenaPreset['colors'] = LOOK.arena): THREE.BufferGeometry {
  const bs = ring(A.boardBlockFt, A.boardGapFt);
  const wall = sweep(bs, [
    { o0: 0, h0: 0, o1: 0, h1: bT, color: all(A.boards) },
    { o0: 0.6, h0: 0, o1: 0.6, h1: bT, color: all(A.boards) },
    { o0: -0.03, h0: 0, o1: -0.03, h1: 0.9, color: all(A.kick) },
    { o0: -0.03, h0: 1.5, o1: -0.03, h1: 3.1, color: (s) => (s.straight && !s.gap ? A.ads[s.block % A.ads.length] : null) },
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

/** Clear glass panels between the stanchions, from the cap rail up. */
export function glassGeometry(): THREE.BufferGeometry {
  return sweep(ring(A.glassBlockFt, A.stanchionFt), [
    { o0: 0.2, h0: bT + 0.12, o1: 0.2, h1: glassTop, color: (s) => (s.gap ? null : A.glass) },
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
    // The riser faces the ice, so it is what the player sees: it carries the seat color.
    faces.push(
      { o0: rowOffset(i), h0: i ? rowTop(i - 1) : 0, o1: rowOffset(i), h1: rowTop(i), color: (s) => pick(s, seat) },
      { o0: rowOffset(i), h0: rowTop(i), o1: rowOffset(i + 1), h1: rowTop(i), color: (s) => pick(s, A.riser) },
    );
  }
  const top = rowTop(S.rows - 1), back = rowOffset(S.rows) + S.concourseDepth;
  faces.push(
    { o0: rowOffset(S.rows), h0: top, o1: back, h1: top, color: all(A.concourse) },
    { o0: back, h0: top, o1: back, h1: top + S.wallHeight, color: all(A.wall) },
  );
  return sweep(segs, faces);
}

/** Dark roof slab, bright light banks over the ice, and a blank scoreboard block. */
export function roofGeometry(A: ArenaPreset['colors'] = LOOK.arena): THREE.BufferGeometry {
  const out = rowOffset(S.rows) + S.concourseDepth;
  const outline = ring(1e9, 0).map((s) => new THREE.Vector2(s.a.x + s.a.nx * out, s.a.z + s.a.nz * out));
  const slab = new THREE.ShapeGeometry(new THREE.Shape(outline));
  slab.rotateX(-Math.PI / 2);
  slab.translate(0, A.roofHeight, 0);
  const pieces: Piece[] = [{ g: slab, color: A.roof }];
  for (const x of A.bankXs) pieces.push(box(A.bankWidth, 0.6, A.bankLength, x, A.bankHeight, 0, A.bank));
  const sb = A.bankHeight - 12;
  pieces.push(box(16, 7, 16, 0, sb, 0, A.scoreboard));
  for (const [dx, dz, w, d] of [[8.05, 0, 0.1, 13], [-8.05, 0, 0.1, 13], [0, 8.05, 13, 0.1], [0, -8.05, 13, 0.1]]) {
    pieces.push(box(w, 4.5, d, dx, sb, dz, A.scoreboardFace));
  }
  return merge(pieces);
}
