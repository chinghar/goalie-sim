import * as THREE from 'three';
import { band, coarsen, detailCell, detailKey, digit, folds, layers, merge, rows, seams, shape, SKIN, tint, visorArc, type Piece, type Print } from './gear';
import { LOOK } from './look';
import { blend, carve, clip, cone, ellipsoid, inflate, join, mirror, paint, sculpt, slab, trunk, type Mesh, type Sdf } from './sdf';

// Sculpted hockey players, one piece per rig joint. Neighbouring pieces share radius and colour where they overlap,
// so a bent knee or elbow reads as one sleeve. Local X forward, Y up, Z to the player's right.
// No browser APIs (runs in Node tests).

const F = LOOK.figure;
const BOOT = '#17191f';
const HOLDER = '#e8eef5';
export const STEEL = '#d4dde8';
const TRIM_ATK = '#f1f5f9';
const TRIM_DEF = '#1e3a6e';
const GOLD = '#d4a63a';
export const PANTS = tint(F.pants, 1);
const GUARD = '#1a1d24'; // neck guard
/** Skin and hair of the players, picked by jersey number. */
export const TONES = [[SKIN, '#4a3324'], ['#d4a486', '#7d5a36'], ['#b07a58', '#1d1410'], ['#875639', '#17100d'], ['#dcae93', '#8f4f2c'], ['#69422d', '#120d0b']] as const;

export const trimFor = (jersey: string) => (jersey === F.attack ? TRIM_ATK : TRIM_DEF);
export const accentFor = (jersey: string) => (jersey === F.attack ? GOLD : '#94a3b8');

const blendHex = (a: string, b: string, t: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;

const HEM = -0.74;
/** Jersey over shoulder pads: broad square shoulders, narrower waist, loose hem. Centre of the chest at y = 0.3. */
const jerseySdf: Sdf = inflate(
  blend(0.14,
    trunk([
      [HEM, 0.0, 0.43, 0.63], [-0.35, 0.02, 0.36, 0.52], [0.1, 0.03, 0.365, 0.53], [0.5, 0.02, 0.37, 0.6], [0.78, 0, 0.27, 0.47], [0.93, 0.02, 0.17, 0.24], [1.0, 0.03, 0.15, 0.17],
    ], 2.4, 0.05),
    mirror(ellipsoid([0.01, 0.66, 0.55], [0.255, 0.2, 0.22]))),
  // Loose cloth: hem flare, creases fanning down from the armpits, and slack rolls gathered at the waist.
  (x, y, z) => {
    const side = Math.abs(z), pull = Math.max(0, 0.62 - side) * 0.9 + (0.62 - y), fan = Math.exp(-(((y - 0.22) / 0.3) ** 2)) * Math.min(1, side / 0.2);
    const waist = Math.exp(-(((y + 0.36) / 0.2) ** 2));
    return folds(y, z, x, HEM, 0.022) - 0.008 + 0.019 * fan * Math.sin(pull * 21 + side * 9 + (x > 0 ? 0 : 1.7)) + 0.017 * waist * Math.sin(y * 26 + z * 5.5 + (x > 0 ? 0 : 2.1) + Math.sin(z * 7) * 0.8);
  },
);
/** Generic crest: a shield with a bar. Never a real team's mark. */
const shield: Sdf = (_x, y, z) => Math.max(Math.abs(z) - 0.18, (Math.abs(z) - y) * 0.72 - 0.02, y - 0.42 + Math.abs(z) * 0.2);

const torso = (jersey: string, trim = trimFor(jersey), accent = accentFor(jersey)): Piece[] => {
  const pants = trunk([[-1.1, 0.03, 0.3, 0.47], [-0.95, 0.02, 0.36, 0.53], [-0.6, 0, 0.33, 0.48], [-0.45, 0, 0.27, 0.42]], 2.5, 0.08);
  const ahead = (r: Sdf): Sdf => (x, y, z) => Math.max(r(x, y, z), -x);
  const prints: Print[] = [
    [0, ahead(inflate(shield, -0.075)), trim], [0, ahead(inflate(shield, -0.03)), accent], [0, ahead(shield), trim],
    [0, band(HEM + 0.12, HEM + 0.25), trim], [0, band(HEM + 0.28, HEM + 0.32), accent],
    [0, (_x, y, z) => 0.62 - y + Math.abs(z) * 0.12, trim], [0, (_x, y, z) => 0.585 - y + Math.abs(z) * 0.12, accent],
    [1, (x, y, z) => Math.max(Math.abs(x) - 0.03, 0.2 - Math.abs(z), y + 0.62), trim],
  ];
  return layers('skaterTorso', [0.5, 1.26, 0.86], 0.06, [
    [jerseySdf, jersey, 0.86, 0.05, { at: seams((x) => x + 0.02, (_x, y, z) => y - 0.62 - Math.abs(z) * 0.12), plain: true }], [pants, PANTS, 0.78, 0.07],
    [carve(cone([0.01, 0.86, 0], [0.04, 1.01, 0], 0.19, 0.165), cone([0.02, 0.9, 0], [0.05, 1.2, 0], 0.125), 0.02), accent, 0.8, 0.03],
    [cone([0, 0.8, 0], [0.09, 1.2, 0], 0.135, 0.12), GUARD, 0.9, 0.04, { at: rows(0.05, (_x, y) => y), plain: true }],
  ], prints, 0.045);
};

/** Back number: cut from the jersey's own surface, so it follows every fold. */
const back: Record<string, Mesh> = {}; // the same cloth under every number
const numberPieces = (num: number, fill: string, edge: string): Piece[] => {
  const s = String(num), two = s.length > 1;
  const at = two ? [-0.165, 0.165] : [0];
  const digits = join(...at.map((z, i) => digit(s[i]!, z, 0.14, 0.125, 0.2, 0.038)));
  const [inner, outer] = shape(`number-${num}`, () => {
    const cloth = back[detailKey('')] ??= sculpt(inflate(jerseySdf, 0.004), [-0.5, -0.16, -0.42], [-0.06, 0.46, 0.42], detailCell(0.045));
    const [number, rest] = paint(cloth, digits, 0.018);
    return [number, paint(rest, inflate(digits, 0.022), 0.018)[0]];
  });
  return [{ g: inner!.clone(), color: fill, rough: 0.7 }, { g: outer!.clone(), color: edge, rough: 0.7 }];
};

const skull = blend(0.08, ellipsoid([-0.03, 0.05, 0], [0.285, 0.3, 0.232]), ellipsoid([0.08, -0.14, 0], [0.17, 0.2, 0.16]));
/** Face with brow, eye sockets, nose and jaw, shaded where the helmet and brow cast shade, plus the chin strap. */
const helmet = (tone = 0): Piece[] => {
  const [skin, hair] = TONES[tone % TONES.length]!, beard = tone % 3 === 2 ? 0.5 : tone % 3 === 1 ? 0.8 : 0.93;
  const nose = blend(0.03, cone([0.235, 0.0, 0], [0.285, -0.085, 0], 0.024, 0.034), mirror(ellipsoid([0.255, -0.09, 0.03], [0.026, 0.02, 0.02])));
  const jaw = blend(0.06, ellipsoid([0.12, -0.255, 0], [0.125, 0.085, 0.115]), mirror(cone([0.12, -0.25, 0.06], [-0.06, -0.1, 0.17], 0.05, 0.045)));
  const brow = mirror(cone([0.245, 0.045, 0.03], [0.205, 0.05, 0.14], 0.03, 0.026));
  const cheeks = mirror(ellipsoid([0.185, -0.075, 0.105], [0.06, 0.05, 0.05]));
  const lips = ellipsoid([0.235, -0.175, 0], [0.026, 0.024, 0.055]);
  const face = carve(blend(0.045, skull, nose, jaw, brow, cheeks, lips), mirror(ellipsoid([0.275, 0.0, 0.078], [0.05, 0.03, 0.042])), 0.02);
  return layers('face', [0.4, 0.46, 0.34], 0.026, [
    [face, skin, 2.5],
    [mirror(ellipsoid([0.218, -0.002, 0.078], [0.022, 0.0125, 0.026])), '#d3d6d8', 3.25, 0.01],
    [mirror(ellipsoid([0.234, -0.001, 0.077], [0.009, 0.0125, 0.0125])), '#1d1511', 3.1, 0.007],
    [mirror(cone([0.02, 0.05, 0.245], [0.09, -0.32, 0.06], 0.012)), '#14161b', 0.7, 0.014],
    [slab([0.125, -0.327, 0], [0.045, 0.016, 0.066], 0.014), '#14161b', 0.6, 0.016],
    [mirror(cone([0.224, 0.0125, 0.05], [0.214, 0.0105, 0.107], 0.0085)), tint(skin, 0.62), 2.5, 0.01], // upper lids
  ], [
    [0, (x, y, z) => Math.max(Math.abs(y + 0.176) - 0.005, Math.abs(z) - 0.046, 0.2 - x), tint(skin, 0.3)], // mouth line
    [0, (x, y, z) => Math.max(Math.abs(y + 0.178) - 0.019, Math.abs(z) - 0.044 + Math.abs(y + 0.178) * 0.9, 0.2 - x), blendHex(skin, '#8d3f38', 0.4)], // lips
    [0, (x, y, z) => Math.max(Math.abs(y - 0.045 + Math.abs(Math.abs(z) - 0.075) * 0.16) - 0.0085, Math.abs(Math.abs(z) - 0.088) - 0.043, 0.15 - x), hair], // eyebrows
    [0, (x, y, z) => Math.max(Math.hypot((y - 0.004) * 1.5, Math.abs(z) - 0.078) - 0.05, 0.14 - x), tint(skin, 0.66)], // eye sockets
    [0, (_x, y) => 0.052 - y, tint(skin, 0.6)], // forehead, in the shade of the helmet
    [0, (x, y) => Math.max(y + 0.15 + (x < 0.05 ? (0.05 - x) * -0.6 : 0), 0.02 - x, -0.4 - y), blendHex(tint(skin, beard), hair, 1 - beard), 0.8], // stubble or beard
  ]);
};

/** Two-piece hockey helmet: brow line, ear loops, crown ridges and vents. */
const helmetShell = (color: string): Piece[] => {
  const outer = blend(0.05, ellipsoid([-0.035, 0.085, 0], [0.36, 0.315, 0.292]), ellipsoid([-0.17, -0.02, 0], [0.21, 0.2, 0.235]));
  // Cut away below the brow in front, higher behind the ears, lowest at the back of the head.
  const cut: Sdf = (x, y) => (x > 0.02 ? 0.085 : 0.085 - Math.min(1, (0.02 - x) / 0.12) * 0.22) - y;
  const ridges = mirror(cone([0.14, 0.31, 0.1], [-0.24, 0.31, 0.11], 0.055, 0.06));
  // Painted vents: long slots that follow the crown.
  const slot = (x: number, z: number, h: number): Sdf => (px, y, pz) => Math.max(Math.abs(px - x) - h, Math.abs(Math.abs(pz) - z) - 0.014, 0.2 - y);
  const vents = join(slot(0.1, 0.045, 0.055), slot(-0.08, 0.045, 0.07), slot(0.08, 0.17, 0.05), slot(-0.1, 0.18, 0.06));
  const shell = clip(carve(blend(0.12, outer, ridges), inflate(skull, 0.02), 0.01), cut, 0.02);
  const ears = mirror(carve(slab([0.005, -0.03, 0.262], [0.085, 0.125, 0.022], 0.02), slab([0.005, -0.045, 0.262], [0.045, 0.07, 0.06], 0.03), 0.012));
  return layers('shell', [0.46, 0.5, 0.38], 0.028, [
    [shell, color, 0.3], [ears, color, 0.4, 0.018], [mirror(ellipsoid([0.15, 0.1, 0.235], [0.028, 0.028, 0.02])), '#9aa3ad', 0.3, 0.014],
  ], [[0, vents, '#0c0d10', 0.8], [0, (_x, y, z) => Math.max(Math.abs(Math.abs(z) - 0.225) - 0.007, 0.12 - y), tint(color, 0.45)]]);
};

/** Curved half visor, following the brow. */
const visorGlass = (): Piece[] => {
  const p = visorArc(0.325, 0.2, 2.25, 0, 0, 0, '#ffffff'), at = p.g.attributes.position!;
  // Narrower than it is deep, tucked under the brow, and cut higher at the sides.
  for (let i = 0; i < at.count; i++) { const low = at.getY(i) < 0, z = at.getZ(i); at.setXYZ(i, at.getX(i) * 1.04 + (low ? -0.008 : 0), low ? -0.115 + z * z * 0.75 : 0.105, z * 0.87); }
  p.g.computeVertexNormals();
  return [p];
};

/** Pivot at the hip, 1.25 ft to the knee: a short, wide pant leg over a padded sock knee. */
const thigh = (jersey: string): Piece[] => {
  const leg = inflate(clip(blend(0.1, cone([0.0, -0.06, 0], [0.03, -0.9, 0], 0.27, 0.275), slab([0.14, -0.5, 0], [0.145, 0.31, 0.185], 0.08)), (_x, y) => -0.92 - y, 0.05),
    (x, y, z) => 0.015 * Math.sin(y * 13 + z * 6 + x * 5) + 0.008 * Math.sin(y * 29 - z * 11));
  const knee = blend(0.08, cone([0.01, -0.75, 0], [0.01, -1.25, 0], 0.18, 0.175), ellipsoid([0.075, -1.2, 0], [0.13, 0.2, 0.135]));
  return layers('thigh', [0.45, 1.56, 0.42], 0.055, [[leg, PANTS, 0.78, undefined, { at: seams((_x, _y, z) => z - 0.02, (_x, y) => y + 0.3, (_x, y) => y + 0.72) }], [knee, jersey, 0.88]], [[0, (x, y, z) => Math.max(Math.abs(x) - 0.03, 0.12 - Math.abs(z), y + 0.1), tint(PANTS, 1.9)]], 0.04);
};

/** Pivot at the knee, 0.95 ft to the ankle: sock over a shin pad with a calf. */
const shin = (jersey: string = F.attack, trim = trimFor(jersey), accent = accentFor(jersey)): Piece[] => {
  const sock = inflate(blend(0.08,
    cone([0.01, 0.0, 0], [0.0, -0.86, 0], 0.182, 0.13),
    cone([0.085, 0.05, 0], [0.072, -0.62, 0], 0.145, 0.105), ellipsoid([-0.07, -0.28, 0], [0.13, 0.27, 0.14])),
  (x, y, z) => 0.007 * Math.sin(y * 34 + z * 5 + x * 4));
  return layers('shin', [0.36, 1.2, 0.34], 0.046, [[sock, jersey, 0.88]], [
    [0, band(-0.36, -0.24), trim], [0, band(-0.44, -0.4), accent], [0, band(-0.6, -0.48), trim], [0, band(-0.8, -0.755), '#dfe5ec', 0.5],
  ], 0.045);
};

/** Pivot at the ankle: laced boot with tongue, tendon guard and toe cap on a two-post blade holder. */
const foot = (): Piece[] => {
  const boot = blend(0.07, cone([-0.15, -0.09, 0], [0.12, -0.1, 0], 0.13, 0.12), cone([0.1, -0.12, 0], [0.4, -0.145, 0], 0.115, 0.088), cone([-0.05, -0.05, 0], [-0.055, 0.14, 0], 0.142, 0.15));
  const flat = clip(boot, (_x, y) => -0.222 - y, 0.02);
  const open = carve(flat, cone([-0.03, 0.2, 0], [-0.01, 0.4, 0], 0.12), 0.02);
  const laces = join(...[0, 1, 2, 3, 4].map((i) => cone([0.12 + i * 0.045, 0.055 - i * 0.03, -0.065], [0.135 + i * 0.045, 0.05 - i * 0.03, 0.065], 0.013)));
  const holder = join(
    blend(0.03, slab([-0.13, -0.265, 0], [0.09, 0.06, 0.05], 0.03), slab([0.31, -0.265, 0], [0.085, 0.06, 0.045], 0.03), slab([0.09, -0.32, 0], [0.4, 0.026, 0.026], 0.018)));
  return layers('foot', [0.6, 0.42, 0.24], 0.036, [
    [open, BOOT, 0.42, undefined, { at: seams((x, y) => y - 0.02 + x * 0.35, (x, y) => x - 0.29 - y * 0.2, (x) => x + 0.1) }], [slab([-0.17, 0.12, 0], [0.035, 0.15, 0.085], 0.03, 0.12), '#262b35', 0.6], // tendon guard
    [slab([0.095, 0.13, 0], [0.03, 0.16, 0.085], 0.025, -0.35), '#cfd6df', 0.8], [laces, '#eef2f6', 0.8, 0.014], [holder, HOLDER, 0.35, 0.02],
  ], [[0, (x, y, z) => Math.max(Math.abs(y + 0.13 - x * 0.12) - 0.012, 0.06 - Math.abs(z), x - 0.3), '#9aa4b0'], [0, (_x, y) => y + 0.205, '#0b0c0f']], 0.035);
};

/** Steel runner, slightly rockered (bottom at y = -0.40). */
const steelRunner = (): Piece[] => {
  const blade: Sdf = (x, y, z) => slabRunner(x, y - Math.max(0, Math.abs(x - 0.09) - 0.36) ** 2 * 1.6, z);
  return layers('steel', [0.64, 0.42, 0.04], 0.02, [[blade, STEEL, 0.2]]);
};
const slabRunner = slab([0.09, -0.366, 0], [0.47, 0.034, 0.014], 0.008);

/** Sleeve folds wrap around the arm and bunch towards the elbow. */
const sleeveFolds = (at: number): Sdf => (x, y, z) => 0.016 * Math.sin(y * 21 + Math.atan2(z, x) + Math.sin(y * 9) * 1.3) * (0.5 + Math.max(0, 1 - Math.abs(y - at) * 2.5));
/** Pivot at the shoulder, 0.78 ft to the elbow. */
const upperArm = (jersey: string, trim = trimFor(jersey)): Piece[] => {
  const s = inflate(blend(0.08, cone([0, -0.02, 0], [0, -0.78, 0], 0.19, 0.156), ellipsoid([-0.03, -0.74, 0], [0.165, 0.2, 0.16])), sleeveFolds(-0.7));
  return layers('upperArm-s', [0.34, 1.1, 0.34], 0.046, [[s, jersey, 0.86]], [[0, band(-0.56, -0.42), trim], [0, (x, y, z) => -0.1 - y + 0.25 * Math.abs(x) - 0.06 * z, trim]], 0.045);
};

/** Pivot at the elbow, 0.76 ft to the grip: sleeve, flared cuff, and a glove with rolls and a thumb, closed on the stick. */
const forearm = (jersey: string, accent = accentFor(jersey)): Piece[] => {
  const s = inflate(cone([0, 0, 0], [0, -0.4, 0], 0.158, 0.13), sleeveFolds(0));
  const cuff = blend(0.03, cone([0, -0.4, 0], [0, -0.5, 0], 0.15, 0.125), slab([0, -0.45, 0], [0.13, 0.09, 0.15], 0.05));
  const back = blend(0.022, ...[-0.57, -0.655, -0.74].map((y, i) => cone([0.055 + i * 0.012, y, -0.075], [0.055 + i * 0.012, y, 0.075], 0.062)), slab([0, -0.62, 0], [0.09, 0.13, 0.115], 0.05));
  const fingers = blend(0.016, ...[-0.09, -0.03, 0.03, 0.09].map((z) => cone([0.085, -0.79, z], [-0.035, -0.85, z], 0.04, 0.036)));
  const thumb = cone([-0.02, -0.62, 0.115], [-0.075, -0.8, 0.06], 0.045, 0.036);
  return layers('forearm-s', [0.32, 1.0, 0.32], 0.034, [
    [s, jersey, 0.86, 0.046], [cuff, F.glove, 0.5], [back, tint(F.glove, 1.45), 0.5, 0.024, { at: seams((_x, y) => y + 0.5, (_x, _y, z) => z + 0.04, (_x, _y, z) => z - 0.04) }], [join(fingers, thumb), F.glove, 0.55, 0.02],
  ], [[1, band(-0.41, -0.36), accent], [2, band(-0.615, -0.605), tint(F.glove, 0.4)]], 0.03);
};

/** Back numbers by skater slot; the shooter wears 9. */
export const NUMBERS = [17, 22, 4, 61, 88, 14, 27, 6, 71, 12, 43];
/** Builders of every sculpted skater shape, for sculpting ahead of time (colours do not matter). */
export const FIGURE_SHAPES: (() => unknown)[] = [
  () => torso(F.attack), () => helmet(), () => helmetShell(F.attack), () => { foot(); steelRunner(); }, () => { upperArm(F.attack); thigh(F.attack); shin(F.attack); },
  () => forearm(F.attack), () => { for (const n of [9, ...NUMBERS]) numberPieces(n, F.attack, F.attack); },
];

const cache = new Map<string, THREE.BufferGeometry>();
const KEEP = 90; // two teams with every number use about 40; the oldest kits beyond this are freed
const once = (name: string, f: () => Piece[]) => {
  const key = detailKey(name);
  let g = cache.get(key);
  if (!g) {
    g = merge(f());
    // Each shape carries its distant version, and points back from it (see setDetail in rig.ts).
    if (g.index && key === name) { const far = coarsen(g, LOOK.detail.cell); g.userData.far = far; far.userData.near = g; }
    cache.set(key, g);
    if (cache.size > KEEP) { const old = cache.keys().next().value!; const o = cache.get(old)!; (o.userData.far as THREE.BufferGeometry | undefined)?.dispose(); o.dispose(); cache.delete(old); }
  }
  return g;
};
/** Light kits wear white helmets, dark kits wear their own darkened colour. */
export const helmetColor = (jersey: string) => {
  const c = new THREE.Color(jersey), light = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return light > 0.5 ? '#e6eaee' : tint(jersey, light > 0.12 ? 0.3 : 0.55);
};
export const torsoGeometry = (jersey: string, trim?: string, accent?: string) =>
  once(`torso|${jersey}|${trim ?? ''}|${accent ?? ''}`, () => torso(jersey, trim, accent));
export const numberGeometry = (num: number, jersey: string, trim = trimFor(jersey), accent = accentFor(jersey)) =>
  once(`number|${num}|${trim}|${accent}`, () => numberPieces(num, trim, accent));
export const upperArmGeometry = (jersey: string, trim?: string) =>
  once(`upperArm|${jersey}|${trim ?? ''}`, () => upperArm(jersey, trim));
export const forearmGeometry = (jersey: string, accent?: string) =>
  once(`forearm|${jersey}|${accent ?? ''}`, () => forearm(jersey, accent));
export const helmetGeometry = (tone = 0) => once(`helmet|${tone}`, () => helmet(tone));
export const helmetShellGeometry = (jersey: string) => once(`helmetShell|${jersey}`, () => helmetShell(helmetColor(jersey)));
export const visorGlassGeometry = () => once('visorGlass', visorGlass);
export const thighGeometry = (jersey: string) => once(`thigh|${jersey}`, () => thigh(jersey));
export const shinGeometry = (jersey: string = F.attack, trim?: string, accent?: string) =>
  once(`shin|${jersey}|${trim ?? ''}|${accent ?? ''}`, () => shin(jersey, trim, accent));
export const footGeometry = () => once('foot', foot);
export const steelRunnerGeometry = () => once('steelRunner', steelRunner);
