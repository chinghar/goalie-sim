import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { NET, RINK } from '../sim/config';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toThree } from './coords';
import { LOOK } from './look';

const LINE = new THREE.LineBasicMaterial({ depthTest: false });
const SUGGESTED = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, depthTest: false });
const ACTUAL = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, depthTest: false });
const ring = new THREE.RingGeometry(0.55, 0.75, 32);
// The actual position is four separated arcs, so it differs from the suggested solid ring without relying on color.
const arcs = (() => {
  const gs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) gs.push(new THREE.RingGeometry(1.0, 1.25, 8, 1, (i * Math.PI) / 2 + 0.2, Math.PI / 2 - 0.4));
  return mergeGeometries(gs)!;
})();
const ORDER = 10; // drawn after the goalie, over it, in every camera
const LIFT = 0.03; // above the ice paint

/**
 * Replay analysis on the ice: lines from the release point to both posts (the shooting angle),
 * the suggested goalie position (solid ring) and where the goalie was at release (ring of four separate arcs).
 * Colors come from the color mode setting.
 */
export function AnalysisOverlay() {
  const analysis = useStore((s) => s.analysis);
  const show = useStore((s) => s.replayActive && s.settings.showAnalysis);
  const mode = useStore((s) => s.settings.a11y.colorMode);
  useEffect(() => {
    const c = LOOK.colorModes[mode];
    LINE.color.set(c.angle);
    SUGGESTED.color.set(c.suggested);
    ACTUAL.color.set(c.actual);
  }, [mode]);
  const geo = useMemo(() => {
    const sim = session.sim;
    if (!analysis || !sim?.atRelease) return null;
    const r = sim.shot.release;
    const v = new THREE.Vector3();
    const pts: THREE.Vector3[] = [];
    for (const side of [-1, 1]) {
      pts.push(toThree(r.x, r.y, LIFT, v).clone());
      pts.push(toThree(RINK.goalLineX, side * (NET.halfWidth + NET.postRadius), LIFT, v).clone());
    }
    return {
      lines: new THREE.BufferGeometry().setFromPoints(pts),
      suggested: toThree(analysis.positioning.x, analysis.positioning.y, LIFT, new THREE.Vector3()),
      actual: toThree(sim.atRelease.x, sim.atRelease.y, LIFT * 2, new THREE.Vector3()),
    };
  }, [analysis]);
  if (!show || !geo) return null;
  return (
    <group>
      <lineSegments renderOrder={ORDER} geometry={geo.lines} material={LINE} />
      <mesh renderOrder={ORDER} geometry={ring} material={SUGGESTED} position={geo.suggested} rotation-x={-Math.PI / 2} />
      <mesh renderOrder={ORDER} geometry={arcs} material={ACTUAL} position={geo.actual} rotation-x={-Math.PI / 2} />
    </group>
  );
}
