import * as THREE from 'three';

/**
 * Realistic L-shaped composite hockey stick with curved blade, rounded toe,
 * left/right handedness mirroring, and real-time shaft flex during the drive phase.
 *
 * Units: feet (skater height H ≈ 6.0 ft ≈ 1.83 m).
 * Local frame: origin at the butt end (top hand); shaft runs down -Y to the heel at y = -SHAFT_LEN;
 * blade extends forward (+X) at a 135° lie angle with a max 19mm (0.062 ft) forehand curve in ±Z.
 */
export const STICK_SPEC = {
  /** Total shaft length from butt end to heel (~0.85 * H; skater height H ≈ 5.15 ft in rig coords). */
  shaftLen: 4.25,
  shaftW: 0.095,  // width along X (blade plane)
  shaftD: 0.062,  // thickness along Z
  /** Blade dimensions: 30 cm long (0.98 ft), 7 cm tall (0.23 ft), 1.8 cm thick (0.058 ft). */
  bladeLen: 0.98,
  bladeH: 0.23,
  bladeT: 0.058,
  /** Max forehand curve: 19 mm ≈ 0.062 ft. */
  curveFt: 0.062,
  /** Lie angle: ~135° between shaft and blade (45° down from horizontal -> blade rests flat on ice when shaft leans ~45°). */
  lieRad: (135 * Math.PI) / 180,
  /** Hand positions along shaft (0 = butt end, 1 = heel). */
  topHandFrac: 0.05,
  bottomHandFrac: 0.36,
} as const;

const SHAFT_SEGS = 8;
const BLADE_SEGS = 8;

export const SHAFT_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 });
export const BLADE_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 });

/** Build a curved hockey blade geometry with rounded toe, mirrored by `hand` (+1 right, -1 left). */
function makeBladeGeometry(hand: -1 | 1): THREE.BufferGeometry {
  const { bladeLen: L, bladeH: H, bladeT: T, curveFt: C } = STICK_SPEC;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  const tape = new THREE.Color('#eceff3');
  const dark = new THREE.Color('#1d2026');

  // Cross-section ring at each segment along the blade length (0 = heel, 1 = rounded toe).
  const rings = BLADE_SEGS + 1;
  for (let i = 0; i <= BLADE_SEGS; i++) {
    const u = i / BLADE_SEGS;
    const x = u * L;
    // Slight forehand curve peaking near 65% along the blade (curves toward -hand * Z = toward skater's front/forehand).
    const zCurve = -hand * C * Math.sin(Math.pow(u, 1.15) * Math.PI * 0.85);
    // Rounded toe taper in height over the last 22% of the blade.
    const toeT = u > 0.78 ? Math.sqrt(Math.max(0.06, 1 - ((u - 0.78) / 0.22) ** 2)) : 1;
    const hHalf = (H * 0.5) * toeT;
    const yMid = H * 0.5;
    const y0 = yMid - hHalf;
    const y1 = yMid + hHalf;
    const tHalf = T * 0.5 * (u > 0.85 ? 0.85 : 1);

    // 4 vertices per ring: bottom-L, bottom-R, top-R, top-L
    pos.push(
      x, y0, zCurve - tHalf,
      x, y0, zCurve + tHalf,
      x, y1, zCurve + tHalf,
      x, y1, zCurve - tHalf,
    );
    const c = u < 0.14 ? dark : tape;
    for (let k = 0; k < 4; k++) col.push(c.r, c.g, c.b);
  }

  for (let i = 0; i < BLADE_SEGS; i++) {
    const a = i * 4, b = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      idx.push(a + k, b + k, b + kn, a + k, b + kn, a + kn);
    }
  }
  // End caps (heel and toe).
  idx.push(0, 2, 1, 0, 3, 2);
  const last = (rings - 1) * 4;
  idx.push(last, last + 1, last + 2, last, last + 2, last + 3);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export const bladeGeoR = makeBladeGeometry(1);
export const bladeGeoL = makeBladeGeometry(-1);

export type HockeyStick = {
  root: THREE.Group;
  shaftMesh: THREE.Mesh;
  bladeMesh: THREE.Mesh;
  /** Set shaft flex (0 = rigid, 1 = max bow during drive) and handedness (+1 R, -1 L) with zero allocations. */
  update: (flex: number, hand: -1 | 1) => void;
  /** Butt-end top-hand local position & lower-hand local position (at current flex). */
  topHand: THREE.Vector3;
  bottomHand: THREE.Vector3;
  heelLocal: THREE.Vector3;
  pocketLocal: THREE.Vector3;
  toeLocal: THREE.Vector3;
  dispose: () => void;
};

/** Create a rigid/flexing L-shaped composite hockey stick with pre-allocated vertex buffer. */
export function makeHockeyStick(): HockeyStick {
  const { shaftLen: L, shaftW: W, shaftD: D } = STICK_SPEC;
  const rings = SHAFT_SEGS + 1;
  const pos = new Float32Array(rings * 4 * 3);
  const col = new Float32Array(rings * 4 * 3);
  const idx: number[] = [];

  const grip = new THREE.Color('#e8edf2');
  const carbon = new THREE.Color('#1a1d24');
  const accent = new THREE.Color('#38bdf8');

  const writeShaft = (flex: number) => {
    const bowMax = flex * 0.34; // max mid-lower shaft bow in ft during heavy slap/snap drive
    for (let i = 0; i <= SHAFT_SEGS; i++) {
      const u = i / SHAFT_SEGS; // 0 = butt, 1 = heel
      const y = -u * L;
      // Shaft bends smoothly backward (-X) in the lower 65% of the shaft below the bottom hand.
      const bend = u > 0.25 ? -bowMax * Math.sin(((u - 0.25) / 0.75) * Math.PI) : 0;
      const hw = W * 0.5, hd = D * 0.5;
      const o = i * 12;
      pos[o] = bend - hw;     pos[o + 1] = y; pos[o + 2] = -hd;
      pos[o + 3] = bend + hw; pos[o + 4] = y; pos[o + 5] = -hd;
      pos[o + 6] = bend + hw; pos[o + 7] = y; pos[o + 8] = hd;
      pos[o + 9] = bend - hw; pos[o + 10] = y; pos[o + 11] = hd;
    }
  };

  for (let i = 0; i <= SHAFT_SEGS; i++) {
    const u = i / SHAFT_SEGS;
    const c = u <= 0.13 ? grip : (u >= 0.48 && u <= 0.58) ? accent : carbon;
    const o = i * 12;
    for (let k = 0; k < 4; k++) {
      col[o + k * 3] = c.r;
      col[o + k * 3 + 1] = c.g;
      col[o + k * 3 + 2] = c.b;
    }
  }
  for (let i = 0; i < SHAFT_SEGS; i++) {
    const a = i * 4, b = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      idx.push(a + k, b + k, b + kn, a + k, b + kn, a + kn);
    }
  }
  idx.push(0, 1, 2, 0, 2, 3);
  const last = (rings - 1) * 4;
  idx.push(last, last + 2, last + 1, last, last + 3, last + 2);

  writeShaft(0);
  const shaftGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  shaftGeo.setAttribute('position', posAttr);
  shaftGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  shaftGeo.setIndex(idx);
  shaftGeo.computeVertexNormals();

  const root = new THREE.Group();
  const shaftMesh = new THREE.Mesh(shaftGeo, SHAFT_MAT);
  shaftMesh.castShadow = true;
  root.add(shaftMesh);

  const bladeMesh = new THREE.Mesh(bladeGeoR, BLADE_MAT);
  bladeMesh.position.set(0, -L, 0);
  // Join blade at 135° to shaft: shaft is along +Y from heel, so 135° from +Y is -45° from +X.
  bladeMesh.rotation.z = -(Math.PI - STICK_SPEC.lieRad);
  bladeMesh.castShadow = true;
  root.add(bladeMesh);

  const topHand = new THREE.Vector3(0, -L * STICK_SPEC.topHandFrac, 0);
  const bottomHand = new THREE.Vector3(0, -L * STICK_SPEC.bottomHandFrac, 0);
  const heelLocal = new THREE.Vector3(0, -L, 0);
  const toeAngle = -(Math.PI - STICK_SPEC.lieRad);
  const pocketU = 0.45;
  const pocketLocal = new THREE.Vector3(
    Math.cos(toeAngle) * STICK_SPEC.bladeLen * pocketU,
    -L + Math.sin(toeAngle) * STICK_SPEC.bladeLen * pocketU,
    0,
  );
  const toeLocal = new THREE.Vector3(
    Math.cos(toeAngle) * STICK_SPEC.bladeLen,
    -L + Math.sin(toeAngle) * STICK_SPEC.bladeLen,
    0,
  );

  let lastFlex = 0;
  let lastHand: -1 | 1 = 1;

  const update = (flex: number, hand: -1 | 1) => {
    const f = Math.max(0, Math.min(1, flex));
    if (Math.abs(f - lastFlex) > 0.005) {
      lastFlex = f;
      writeShaft(f);
      posAttr.needsUpdate = true;
      shaftGeo.computeVertexNormals();
      // Slight heel lag as the shaft bows back during drive.
      const ang = toeAngle - f * 0.14;
      bladeMesh.rotation.z = ang;
      pocketLocal.set(
        Math.cos(ang) * STICK_SPEC.bladeLen * pocketU,
        -L + Math.sin(ang) * STICK_SPEC.bladeLen * pocketU,
        0,
      );
      bottomHand.x = -f * 0.34 * Math.sin(((STICK_SPEC.bottomHandFrac - 0.25) / 0.75) * Math.PI);
    }
    if (hand !== lastHand) {
      lastHand = hand;
      bladeMesh.geometry = hand > 0 ? bladeGeoR : bladeGeoL;
    }
  };

  return {
    root,
    shaftMesh,
    bladeMesh,
    update,
    topHand,
    bottomHand,
    heelLocal,
    pocketLocal,
    toeLocal,
    dispose: () => { shaftGeo.dispose(); },
  };
}
