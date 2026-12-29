import { MeshoptSimplifier as M } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import type { Mesh, Sdf } from './sdf';

// Only the sculpting thread loads this (meshoptimizer, bundled with Three.js).

/** Weights of the normal and the seam distance against the shape itself. */
const WEIGHTS = [0.5, 0.5, 0.5, 3];
const SEAM_REACH = 0.06; // ft from a seam within which its distance must stay exact

/** Fewer triangles where a closed shape is flat, the same where it bends. Points never move, so the surface stays exact. */
export function simplify(m: Mesh, triangles: number, seam?: Sdf): Mesh {
  const n = m.pos.length / 3, extra = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    extra.set([m.nor[o]!, m.nor[o + 1]!, m.nor[o + 2]!, seam ? Math.max(-SEAM_REACH, Math.min(SEAM_REACH, seam(m.pos[o]!, m.pos[o + 1]!, m.pos[o + 2]!))) : 0], i * 4);
  }
  const [idx] = M.simplifyWithAttributes(new Uint32Array(m.idx), new Float32Array(m.pos), 3, extra, 4, WEIGHTS, null, Math.round(triangles) * 3, 1, []);
  const to = new Int32Array(n).fill(-1), out: Mesh = { pos: [], nor: [], ao: [], idx: [] };
  for (const i of idx) {
    if (to[i]! < 0) {
      to[i] = out.pos.length / 3;
      for (let k = 0; k < 3; k++) { out.pos.push(m.pos[i * 3 + k]!); out.nor.push(m.nor[i * 3 + k]!); }
    }
    out.idx.push(to[i]!);
  }
  return out;
}
export const simplifyReady: Promise<void> = M.ready;
