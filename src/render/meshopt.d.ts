// Three.js ships this file without types.
declare module 'three/examples/jsm/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: {
    ready: Promise<void>;
    simplifyWithAttributes(
      indices: Uint32Array, positions: Float32Array, positionStride: number, attributes: Float32Array, attributeStride: number, weights: readonly number[],
      lock: Uint8Array | null, targetIndexCount: number, targetError: number, flags: readonly string[],
    ): [indices: Uint32Array, error: number];
  };
}
