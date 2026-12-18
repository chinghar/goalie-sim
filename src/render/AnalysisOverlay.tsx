import { useMemo } from 'react';
import * as THREE from 'three';
import { NET, RINK } from '../sim/config';
import { session } from '../ui/session';
import { useStore } from '../ui/store';
import { toThree } from './coords';

const LINE = new THREE.LineBasicMaterial({ color: '#ffb020' });
const SUGGESTED = new THREE.MeshBasicMaterial({ color: '#36d27a', side: THREE.DoubleSide });
const ACTUAL = new THREE.MeshBasicMaterial({ color: '#ff8a3d', side: THREE.DoubleSide });
const ring = new THREE.RingGeometry(0.55, 0.75, 32);
const LIFT = 0.03; // above the ice paint

/**
 * Replay analysis on the ice: lines from the release point to both posts (the shooting angle),
 * the suggested goalie position (green ring) and where the goalie was at release (orange ring).
 */
export function AnalysisOverlay() {
  const analysis = useStore((s) => s.analysis);
  const show = useStore((s) => s.replayActive && s.settings.showAnalysis);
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
      <lineSegments geometry={geo.lines} material={LINE} />
      <mesh geometry={ring} material={SUGGESTED} position={geo.suggested} rotation-x={-Math.PI / 2} />
      <mesh geometry={ring} material={ACTUAL} position={geo.actual} rotation-x={-Math.PI / 2} />
    </group>
  );
}
