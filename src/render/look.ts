import type { ColorMode } from '../ui/bindings';
import type { Burst } from './broadcast/particles';

const BASE = {
  gear: {
    white: '#f3f5f8', // stick tape
    dark: '#2a2d33', // sticks and mask cage
  },
  figure: {
    attack: '#8f2430', defend: '#e9edf2', pants: '#23262b', helmet: '#15171a',
    visor: '#c9d0d8', glove: '#1d2025', skate: '#d8dde3', steel: '#8a9099',
  },
  figureVary: { height: 0.035, build: 0.05 }, // most a skater differs from the average: height above the waist, and width
  dpr: { low: 1, mediumMax: 1.25, highMax: 1.3 }, // pixel ratio per quality tier
  arena: {
    boards: '#d9dfe5', kick: '#c4981c', cap: '#a01824', stanchion: '#5d6976',
    ads: ['#1f4569', '#6e2532', '#224f3e', '#8e96a2'], // subdued broadcast board blocks
    glass: '#cfe6f5', glassOpacity: 0.07, netting: '#12171e', nettingOpacity: 0.34,
    seatA: '#22344f', seatB: '#1a2940', aisle: '#26303d', riser: '#121a26', concourse: '#0e1520', wall: '#0b1019',
    roof: '#1a222d', bank: '#e8f2fc', scoreboard: '#101824', scoreboardFace: '#162232',
    boardBlockFt: 18, boardGapFt: 2, glassBlockFt: 9, stanchionFt: 0.16,
    endGlassHeight: 12, netHeight: 8, // glass behind the goals is taller, with netting above it
    roofHeight: 52, bankHeight: 48, bankXs: [-75, -50, -25, 0, 25, 50, 75], bankWidth: 4, bankLength: 74,
  },
  // One row layout shared by the stand geometry and crowd seats.
  stands: {
    rows: 16, rowRise: 1.5, rowDepth: 2.8, firstRowOffset: 5, firstRowHeight: 2.5,
    aisleEveryFt: 26, aisleWidthFt: 3.5, concourseDepth: 10, wallHeight: 16,
  },
  // Spectators: realistic NHL arena crowd palette (muted jackets/hoodies with scattered team jerseys).
  crowd: {
    seats: 5000, packed: 0.92, // seats in the bowl; share taken on a full night
    shirts: 0.5, fade: 0.3, // share in team shirts, and how far those fade towards grey
    home: '#1d4b9e', // default home shirts
    lightLow: 0.74, lightHigh: 1.2, // arena light on the front and back rows (1 = as lit as the ice)
    upper: { clothes: 2.1, shade: 0.8 }, // upper rows: clothes lifted so they do not read as black, and light left at the feet
    nearFt: { medium: [8, 45], high: [22, 80] }, // close-up, middle and distant people: where each gives way to the next
    palette: [
      '#1e2938', '#263344', '#1b222c', '#2c3848', '#333b46', '#212c38',
      '#7d222e', '#8e2835', '#cfd8e3', '#233856', '#38323c', '#2a3632',
      '#1f2630', '#424b57', '#5a4a3a', '#3d4a3f', '#6d7078', '#4b3a4d', '#7c6a52', '#2d4a55',
    ],
  },
  ice: {
    roughness: 0.11, wearAlpha: 0.11, wearColor: '#90a2b4', wearPxPerFt: 8, // clean resurfaced ice with restrained blade wear
    creaseStrokes: 190, slotStrokes: 165, rinkStrokes: 110, // subtle multi-scale wear, never dirty or washed out
    color: '#8793a3', red: '#a80314', blue: '#0a2f86', crease: '#4a9bd2',
    softMirror: 0.2, // Low: strength of the players' painted reflections
    mirrorPx: { medium: 384, high: 768 }, mirror: 1.7, mirrorHead: 0.16, streak: 1.3, glint: 0.34, scratchFt: 7, bump: 0.24, snowDeep: '#5f9fd6', // Medium and High: mirror texture size and strength, how much shows looking straight down, and how far it smears toward the eye; how much of the key light glints on the ice; feet covered by the scratch map, and how deep it looks; the blue that light picks up inside snow
  },
  light: { hemisphere: 0.3, key: 3.6, environment: 0.5, exposure: 0.85 },
  keyFrom: { back: 62, up: 40, side: -34, color: '#ffdaa8' }, // Medium and High: the key light stands this far (ft) behind the play, low and warm, so shadows are long and the ice shines toward the goalie
  rim: 1.35, // cool light from behind the play, which lifts players off the background
  // Low graphics: painted light. Ice and paint colours, light on the front and back rows, stands and roof brightness, and the lamps on players.
  roofLift: 1.1, // light the lamps throw back up onto the roof, strongest beside them
  low: { ice: '#dfe9f3', red: '#c1182a', blue: '#17479a', crease: '#8cc4ea', crowdNear: 0.62, crowdFar: 0.42, stands: '#d5dce6', roof: '#a3adba', fill: 1.5, key: 2, rim: 0.9 },
  // Key light shadow (High; smaller map on Medium): half width of the lit square (ft), map size, softness.
  shadow: { halfFt: 34, high: 2048, medium: 1024, radius: 3 },
  // Skaters farther than `farFt` use shapes simplified to `cell` (ft): under a pixel at that range. Low sculpts everything on a grid `low` times coarser, thin parts `lowFine` times. `keep`: on Medium and High, the share of the triangles left after flat areas lose theirs.
  detail: { cell: 0.05, farFt: 34, low: 2.3, lowFine: 1.5, keep: 0.4 },
  // The realistic skater's uniform, in ft: jersey heights from the middle of the chest, distances down the sleeve from the shoulder, and heights on the sock below the knee.
  human: {
    jersey: {
      yoke: 0.5, yokeSlope: 0.12, cap: 0.16, crest: 0, number: 0.16,
      hem: [[-0.84, -0.7]], hemAccent: [[-0.66, -0.62]], sleeve: [[0.84, 0.98]], sleeveAccent: [[1.02, 1.06]],
    },
    through: 0.4, // share of LOOK.skin.through: this skin is painted redder where blood shows
    folds: 0.6, knit: 420, // how much deeper the baked folds look on cloth, and knit stitches across the texture
    press: 0.2, // ft of jersey pushed in behind the gloves and the shaft
    reach: 0.72, // ft the top hand of a skater without the puck stays ahead of the spine
    lowHand: 0.27, // and how far down the stick their lower hand holds it
    wrist: 0.55, // most the shaft leans along the forearm before the hand stops following it
    // The shooter, then the other skaters in order, then your goalie and the far one. `face`: which face in the file (0 is the first); `beard`: none, stubble, full.
    people: [
      { face: 0, skin: '#dcae93', hair: '#4a3022', eye: '#5d8299', beard: 0.55 },
      { face: 1, skin: '#7a4d34', hair: '#120d0b', eye: '#3a2214', beard: 0.5 },
      { face: 4, skin: '#e0b59c', hair: '#8a6138', eye: '#6f8f7c', beard: 0.15 },
      { face: 2, skin: '#d2a380', hair: '#17110e', eye: '#38241a', beard: 0.12 },
      { face: 3, skin: '#b98360', hair: '#1d1410', eye: '#4a2f1d', beard: 1 },
      { face: 5, skin: '#e2b8a2', hair: '#a8592c', eye: '#7296ab', beard: 0.95 },
      { face: 4, skin: '#d7a88c', hair: '#3a2618', eye: '#5a4028', beard: 0.4 },
      { face: 1, skin: '#5b3825', hair: '#0e0a09', eye: '#2c1a10', beard: 0.85 },
      { face: 0, skin: '#e3bba4', hair: '#b78f58', eye: '#7fa0b4', beard: 0.3 },
      { face: 2, skin: '#c79873', hair: '#1a1310', eye: '#3a261a', beard: 0.45 },
      { face: 3, skin: '#a06c4b', hair: '#160f0c', eye: '#40281a', beard: 0.25 },
      { face: 5, skin: '#d9aa90', hair: '#5b3d26', eye: '#6b7f5e', beard: 0.7 },
    ],
    goalies: [
      { face: 4, skin: '#dbab90', hair: '#4b3322', eye: '#64879c', beard: 0.45 },
      { face: 3, skin: '#8a5a3e', hair: '#130e0b', eye: '#38231a', beard: 0.6 },
    ],
    tuck: 0.06, // how far a skater's sleeves draw in to fit inside the gloves, ft
    mask: { size: 0.93, neck: 1.12, x: -0.055, y: 0.045 }, // how a face sits in a goalie's mask: its size, how thick the neck under it is, and ft ahead of and above the middle
    hairGrain: [230, 60], // whiskers to a foot of skin: across, and along them
    sock: { trim: [[-0.28, -0.14], [-0.54, -0.4]], accent: [[-0.36, -0.32]] },
  },
  // Surface maps on gear and jerseys: texture size, how many feet one covers, how deep it looks, and how dark creases, puck smears and worn cloth get.
  surface: { size: 256, clothFt: 1.7, leatherFt: 0.9, clothBump: 3.6, leatherBump: 1.4, dip: 0.3, scuff: 0.4, wear: 0.06 },
  // Players' faces: light that passes through skin (strength, colour) and the glint of the arena lamps in an eye.
  skin: { through: 0.75, tint: [1, 0.3, 0.16], glint: 2.2 },
  // Particles: `pool` is the most in the air at once. Rows are read by broadcast/particles.ts (sizes in ft, speeds in ft/s, life in seconds).
  effects: {
    pool: 900, snow: '#e2eeff', snowGlow: 1.4, shade: '#7c93ae', spark: '#ffc169', sparkGlow: 7, cloudAlpha: 0.75,
    stopFlakes: { kind: 'flake', count: 18, life: [0.28, 0.7], size: [0.04, 0.12], speed: [2, 11], up: [1, 6.2], fan: 0.95, drag: 1.8, gravity: 14 },
    stopCloud: { kind: 'cloud', count: 2, life: [0.5, 1], size: [0.7, 1.3], speed: [1.5, 6], up: [0.5, 1.8], fan: 0.7, drag: 2.6, gravity: 1.5 },
    post: { kind: 'spark', count: 24, life: [0.1, 0.34], size: [0.025, 0.045], speed: [5, 20], up: [-3, 9], fan: 1.5, drag: 3, gravity: 20 },
    pad: [
      { kind: 'flake', count: 26, life: [0.25, 0.5], size: [0.04, 0.1], speed: [3, 10], up: [0.5, 5], fan: 1.2, drag: 3, gravity: 14 },
      { kind: 'cloud', count: 5, life: [0.3, 0.55], size: [0.7, 1.1], speed: [2, 6], up: [0, 1.2], fan: 1.2, drag: 4, gravity: 1 },
    ],
    glove: [
      { kind: 'cloud', count: 5, life: [0.2, 0.4], size: [0.4, 0.7], speed: [0.5, 3], up: [-0.5, 1.6], fan: 3, drag: 4, gravity: 0.5 },
      { kind: 'flake', count: 8, life: [0.2, 0.4], size: [0.03, 0.06], speed: [1, 4], up: [0, 2.5], fan: 3, drag: 3, gravity: 10 },
    ],
    blocker: [{ kind: 'flake', count: 28, life: [0.18, 0.42], size: [0.035, 0.08], speed: [8, 18], up: [-1, 6], fan: 1, drag: 3.5, gravity: 14 }],
    netFlakes: { kind: 'flake', count: 90, life: [0.5, 1.1], size: [0.04, 0.1], speed: [0, 3], up: [-0.5, 3.4], fan: 3.1, drag: 1.5, gravity: 9 },
    netCloud: { kind: 'cloud', count: 8, life: [0.5, 0.9], size: [1, 1.6], speed: [0.2, 1.6], up: [-0.8, 0.4], fan: 3.1, drag: 2, gravity: 1 },
  } satisfies { [k: string]: number | string | Burst | Burst[] },
  sculptThreads: 3, // background threads that sculpt players and gear while the page loads
  maxWait: { sculpt: 10, human: 8, compile: 4 }, // seconds the first frame may wait for each before it goes ahead without
  pace: { settleS: 0.5, sampleS: 1.5, slowS: 0.036, maxS: 0.25 }, // once per browser: Medium drops to Low if frames average longer than slowS (under 28 a second; phones saving power hold 30). One freeze counts as maxS at most
  msaa: 4, // samples on the scene target (Medium and High)
  // Finish passes: occlusion reach (ft), strength and samples (High), bloom threshold (linear light) and strength, replay focus.
  // Contact shadows on the ice: how dark under a body, a pad and a blade; how wide (ft); and how high a pad or blade lifts before its shadow is gone.
  contact: { body: 0.55, pad: 1.1, blade: 1.25, bodyFt: 3.1, bladeFt: [1.6, 0.66], padSpread: 0.7, liftFt: 0.35 },
  finish: { aoRadius: 1.5, aoStrength: 2.1, aoTaps: 10, bloomThreshold: 1.35, bloom: 0.3, focusPastFt: 12, focusBlurPx: 5,
    // Motion blur in High replays: how long the shutter stays open (s), the longest streak (share of the screen's height), the reach (ft) of a player's own blur, and how near (ft) the goalie's own gear stays sharp, and the share of the blur the shooter keeps: the picture is about them.
    shutterS: 1 / 110, streak: 0.035, streakReachFt: 2.6, streakOwnFt: 4, streakShooter: 0.4 },
  // Colour grade in linear light before tone mapping: punchy contrast, framing vignette.
  grade: { whites: [1, 1, 1], contrast: 1.12, saturation: 1.16, vignette: 0.55 },
  // Split toning (Medium and High): what shade and light are multiplied by, and the film grain.
  tone: { shade: [0.76, 0.94, 1.26], light: [1.08, 1, 0.9], grain: 0.014, air: [1, 0.72, 0.42], haze: 0.16 }, // `air` and `haze`: the colour and strength of the lit air toward the key light
  toneMapping: 'aces' as 'aces' | 'agx' | 'neutral',
  // Mask view (src/ui/MaskView.tsx): out-of-focus cage bars and mask rim over the goalie camera. Screen coords 0..1.
  // No bar and no rim inside the clear oval (centre 0.5, 0.5; radii as fractions of width and height).
  mask: {
    barColor: '#1b2028', barOpacity: 0.5, barWidth: 12, blur: 0.55, // barWidth in px; blur in drawing units (1 = 1% of the screen)
    rimColor: '#05070a', rimOpacity: 0.85,
    rimStart: 0.62, // radial gradient offset (0..1 of the half-screen) where the rim begins: just outside the oval
    chinStart: 0.84, // the chin rim darkens the bottom edge from this height down
    clear: { rx: 0.3, ry: 0.275 },
    edgeBlur: 6, edgeDarken: 0.25, // Medium and High: blur radius (px at the far corners) and extra darkening outside the oval
    // A cat-eye cage: near-vertical side bars, short centre bars above and below, brow and chin bars.
    bars: [
      [0.1, 0, 0.13, 1], [0.17, 0.05, 0.185, 0.95], [0.9, 0, 0.87, 1], [0.83, 0.05, 0.815, 0.95],
      [0.5, 0, 0.5, 0.19], [0.5, 0.81, 0.5, 1], [0.04, 0.14, 0.96, 0.14], [0.04, 0.87, 0.96, 0.87], [0.12, 0.95, 0.88, 0.95],
    ] as readonly (readonly [number, number, number, number])[],
  },
  // Motion comfort (src/ui/comfort.ts): steady-camera smoothing time (s), vignette speed band (ft/s), max opacity,
  // and the fraction of the screen half-diagonal left fully clear in the center. Starting values, tuned by eye.
  comfort: { steadyTau: 0.15, vignetteStartSpeed: 1, vignetteFullSpeed: 6, vignetteMaxOpacity: 0.6, vignetteClear: 0.55 },
  // Colorblind-safe palettes (tests/ui/palette.test.ts checks each pair stays apart under the matching simulated deficiency).
  // redGreen avoids red/green (blue vs orange); blueYellow avoids blue/yellow (green vs pink). zone = low, mid, high save %.
  colorModes: {
    standard: { suggested: '#36d27a', actual: '#ff8a3d', angle: '#ffb020', guess: '#ffb020', puck: '#ffffff', save: '#6fe0a0', goal: '#ff6b6b', zone: ['#7e2525', '#676d20', '#257e34'] },
    redGreen: { suggested: '#4aa3ff', actual: '#ffb020', angle: '#ffb020', guess: '#ffb020', puck: '#ffffff', save: '#6fb8ff', goal: '#ffa63d', zone: ['#8a4b00', '#4a4a3a', '#1f5f9f'] },
    blueYellow: { suggested: '#36d27a', actual: '#ff5a8a', angle: '#ffb020', guess: '#ff5a8a', puck: '#ffffff', save: '#6fe0a0', goal: '#ff6b9a', zone: ['#9a2a4a', '#4a4a4a', '#1f7f4a'] },
  } as Record<ColorMode, { suggested: string; actual: string; angle: string; guess: string; puck: string; save: string; goal: string; zone: readonly [string, string, string] }>,
  bench: { climbFt: 3.1, liftFt: 3.6, floorFt: 0.16 }, // the end of a game: over the boards in an arc this long and high
  // After a goal (drawn from S_MOOD). Feet and radians, from the body: x forward, y up, z out to the arm's side.
  party: {
    hand: { x: 0.35, y: 6.7, z: 1.25 }, // a raised hand
    stickTilt: 0.28, // how far the raised stick leans forward, per foot of its length
    upright: 0.6, // share of the skating lean taken out of a celebrating chest
    hopFt: 0.2, hopHz: 2.1, // little jumps once in the group (off with reduced motion)
    tap: { x: 1.7, y: 5.3, everyS: 1.1 }, // the free glove comes down onto a teammate's helmet or shoulder this often
    headDrop: 0.75, slump: 0.2, // the beaten team
    // The light that follows the scorer: from the roof toward center ice, feet.
    light: { color: '#fff3d6', from: { x: 14, y: 62, z: 0 }, radius: 4.6, beam: 0.16, pool: 0.5 },
  },
  // The show after the home team wins, in seconds and feet. `dim`: how far the house lights go down; `roar`: how loud the crowd stays (a shot in the air is 1).
  homeWin: {
    showS: 20, upS: 0.8, downS: 4, dim: 0.62, roar: 2.6,
    spots: 12, lampFt: 62, spotFt: 7, beam: 0.2, pool: 0.55, glow: 260, // spotlights, and the light in the team's colour that falls on the players
    confetti: 2600, confettiLow: 900, confettiS: 13, pieceFt: 0.3, phones: 900, phoneFt: 0.9, phone: 2.4,
  },
  strideJumpFt: 3, // a bigger position change between frames is a seek or restart, not skating
  strideLengthFt: 6, // distance for one full leg cycle
  // Skating pose (src/render/skate.ts). Angles in radians, speeds in ft/s. Starting values, tuned against screenshots.
  skate: {
    standBelow: 0.5, glideFrom: 2, strideFrom: 6, strideFull: 11, // speed bands: full stand below standBelow, glide from glideFrom, stride from strideFrom, full by strideFull
    topSpeed: 21, // NHL top skating speed where stride amplitude and lean peak
    standKnee: 1.02, standFlex: 0.52, standAbduct: 0.14, standAnkle: 0.48,
    glideKnee: 1.18, glideFlex: 0.58, glideAbduct: 0.14, glideAnkle: 0.56,
    strideKnee: 1.3, pushKnee: 0.42, // deep weight-leg knee bend, full extension at push release
    pushAbduct: 0.72, pushBack: 0.46, strideFlex: 0.64, strideAnkle: 0.62, pushAnkle: 0.12, // toe leaves ice last
    leanStand: 0.44, leanTop: 0.74, // 25-42 deg forward torso lean, head stays up facing net
    rollMax: 0.36, rollPerSpeedTurn: 0.01, // centripetal turn bank clamped to rollMax
    crossoverTurn: 1.0, crossoverFull: 2.2, crossAbduct: 0.32, crossPushKeep: 0.58,
    backFrom: 1.6, backFull: 1.95, backLean: 0.18, backTwist: 0.42, backKnee: 0.22, backPushFwd: 0.1,
    smoothTau: 0.15, turnTau: 0.58,
    maxSpeed: 32, // ft/s: a faster move in one tick is two players being pushed apart
    holdS: 0.14, pivotS: 0.26, // shortest time in one skating state; length of a forward-backward pivot
    blendTau: 0.085, jointRate: 14, // seconds to blend between states; fastest a joint may turn, radians per second
    hipMax: 0.9, // radians the hips may turn away from the chest, so the blades follow the way the skater travels
    swingRate: 6, // per second: how fast a shot's or a pass's upper-body swing may build up or fade
    farGoalieTau: 0.45, // seconds: how slowly the far goalie follows the puck across
    shiftFt: 0.28, twistRad: 0.16,
    armStretchMin: 0.75, armStretchMax: 1.3,
    shooterArmStretchMax: 1.6,
  },
} as const;

/** Generic arena presets (Medium and High). Pro is the look above; the others change only colours, light, crowd and ice wear. */
export type ArenaId = 'pro' | 'barn' | 'practice' | 'night';
export const ARENA_IDS: readonly ArenaId[] = ['pro', 'barn', 'practice', 'night'];
type Loose<T> = { readonly [K in keyof T]: T[K] extends string ? string : T[K] extends readonly string[] ? readonly string[] : T[K] extends number ? number : T[K] };
export interface ArenaPreset {
  colors: Loose<typeof BASE.arena>;
  light: { readonly hemisphere: number; readonly key: number; readonly environment: number; readonly exposure: number };
  crowdFill: number; // fraction of LOOK.crowd.seats taken
  crowdNoise: number; // crowd sound level, 0..1
  /** Upper bowl and roof: suite windows (colour, 0..1 lit), LED boards (0..1), light shafts (0..1), haze colour, light on the stands. */
  glow: { readonly suite: string; readonly suites: number; readonly led: number; readonly beams: number; readonly haze: string; readonly bowl: number };
  wearScale: number; // multiplies the ice-wear stroke counts
  grade: { readonly whites: readonly [number, number, number]; readonly contrast: number; readonly saturation: number; readonly vignette: number };
}

const ARENAS: Record<ArenaId, ArenaPreset> = {
  pro: {
    colors: BASE.arena, light: BASE.light, glow: { suite: '#ffc88a', suites: 1, led: 1, beams: 1.5, haze: '#2b2f3d', bowl: 0.7 },
    crowdFill: 1, crowdNoise: 1, wearScale: 1, grade: BASE.grade,
  },
  // Older rink: warm, dimmer light; wood-toned boards; darker walls and roof; half full; well-skated ice.
  barn: {
    colors: {
      ...BASE.arena, boards: '#c9a77c', kick: '#6b4a2e', cap: '#a8865e', ads: ['#5a4a3a', '#6a3a2a', '#3e4a3a', '#8a7a6a'],
      seatA: '#7a3b2e', seatB: '#6a3226', aisle: '#4a3e36', riser: '#2a221c', concourse: '#1c1712', wall: '#16110d', roof: '#050403', bank: '#ffd9a0',
    },
    light: { hemisphere: 0.28, key: 3.7, environment: 0.5, exposure: 0.87 }, // warm but keeps the ice bright
    glow: { suite: '#ffae5e', suites: 0.4, led: 0.35, beams: 0.6, haze: '#312417', bowl: 1.3 },
    crowdFill: 0.5, crowdNoise: 0.6, wearScale: 2,
    grade: { whites: [1.04, 0.99, 0.92], contrast: 1.1, saturation: 1.04, vignette: 0.55 },
  },
  // Practice: empty grey stands, bright flat light, fresh ice, no crowd.
  practice: {
    colors: { ...BASE.arena, ads: ['#b9bec6', '#a9aeb6', '#b9bec6', '#a9aeb6'], seatA: '#5a6470', seatB: '#4e5864' },
    light: { hemisphere: 0.75, key: 2.5, environment: 0.8, exposure: 0.85 },
    glow: { suite: '#cfe0f0', suites: 0.12, led: 0, beams: 0, haze: '#455264', bowl: 2.6 },
    crowdFill: 0, crowdNoise: 0, wearScale: 0.15,
    grade: { whites: [0.98, 1.0, 1.02], contrast: 1.04, saturation: 1, vignette: 0.25 },
  },
  // Night game: dark bowl and roof, light concentrated on the ice, packed crowd.
  night: {
    colors: { ...BASE.arena, seatA: '#2e4a74', seatB: '#263e62', aisle: '#22262e', riser: '#11151b', concourse: '#080a0e', wall: '#06080b', roof: '#020203', bank: '#ffffff' },
    light: { hemisphere: 0.18, key: 4, environment: 0.4, exposure: 0.85 }, // dark bowl, strong light on the ice
    glow: { suite: '#6f9be0', suites: 0.6, led: 1.2, beams: 1.5, haze: '#0d1221', bowl: 0.85 },
    crowdFill: 1, crowdNoise: 1, wearScale: 1.2,
    grade: { whites: [0.99, 1, 1.01], contrast: 1.14, saturation: 1.06, vignette: 0.65 },
  },
};

/** Rendering tuning values (colors, counts). Simulation tuning stays in src/sim/config.ts. */
export const LOOK = {
  ...BASE,
  arenas: ARENAS,
  /** Experimental webcam head tracking: camera-only eye lean (ft) and look angle (rad). */
  headTrack: { maxLeanFt: 0.45, maxDropFt: 0.25, maxYawRad: 0.22, maxPitchRad: 0.14, deadzone: 0.04, smooth: 0.22, lostDecay: 0.12 },
  /** Tight behind-the-mask live Behind goalie view showing the goal posts, pads, five-hole, and hands. */
  // Menu camera, in feet from the goalie: front (toward center ice), side, height, and the point it looks at. `tall` is an
  // upright phone, `wide` a desktop; aspect ratios between the two bounds blend. hero = title shot, setup = shows the shooter.
  menuCam: {
    aspect: [0.5, 1.6], driftFt: 0.9, driftS: 26, moveS: 0.9, arcFt: 7,
    hero: {
      wide: { front: 11, side: 4.6, up: 2, lookFront: 0, lookSide: 2.1, lookUp: 2.1, fov: 43 },
      tall: { front: 11, side: 4, up: 2, lookFront: 0, lookSide: -0.5, lookUp: 0.6, fov: 66 },
    },
    setup: {
      wide: { front: -13, side: -9, up: 11, lookFront: 16, lookSide: 0, lookUp: -3, fov: 50 },
      tall: { front: -13, side: -5, up: 13, lookFront: 12, lookSide: 0, lookUp: -9, fov: 66 },
    },
  },
  /** Entering play from a menu: the camera settles, then the count runs. Presses in the first `guardS` do not skip it (a double click). */
  start: { settleS: 1, countS: 3, guardS: 0.5 },
  /** Goal netting (netCloth.ts): how it catches the puck, swings and settles. */
  net: {
    pocketFt: 0.9, giveFt: 1.1, softFtS: 45, // deepest pocket, reached this far from the frame; a shot this fast fills 63% of it
    catchRate: 32, catchDamp: 10, grip: 0.12, rebound: 0.12, // how quickly the pocket fills and empties (1/s), and the sideways and returned speed left after it
    gravity: 32, holdS: 0.15, returnS: 0.5, returnRate: 14, // the puck drops, then eases back to its simulated place
    damping: 3.5, restore: 90, pull: 0.5, push: 0.08, passes: 2, // swing
    skirtKick: 0.12, // shake from a puck hitting the padding, share of its speed
    limitFt: 1.25, maxStepFt: 0.25, restFt: 0.0006, // furthest from rest, fastest move per tick, and when it counts as still
  },
  creaseCam: { backFt: 5.8, upFt: 1.95, lookAheadFt: 22, fovDeg: 76 },
};

// Gear designer: generic palette and original preset designs for the player's goalie gear. Settings store keys only.
export const GEAR_PALETTE = {
  white: '#f3f5f8', silver: '#c9d3df', black: '#22252a', navy: '#2f4d78', royal: '#2f6fd6', teal: '#2a9d9d',
  green: '#2f7a4d', gold: '#e3b62f', orange: '#e07a2f', red: '#c23a3a', maroon: '#7a2533', purple: '#6b4fa0',
  tan: '#b57b42',
} as const;
export type GearKey = keyof typeof GEAR_PALETTE;
export type PadStyle = 'plain' | 'stripes' | 'vintage' | 'chevron' | 'split';
export type MaskStyle = 'solid' | 'stripes' | 'flames' | 'bolts' | 'vintage';
export const PAD_STYLES_ALL = ['plain', 'stripes', 'vintage', 'chevron', 'split'] as const;
export const MASK_STYLES_ALL = ['solid', 'stripes', 'flames', 'bolts', 'vintage'] as const;
export type GearSetting = {
  main: GearKey; trim: GearKey; accent: GearKey; mask: GearKey; jersey: GearKey;
  padStyle: PadStyle; maskStyle: MaskStyle;
};
export const GEAR_SLOTS = ['main', 'trim', 'accent', 'mask', 'jersey'] as const;
/** The default design (today's look). The other presets live in src/ui/gearPresets.ts, loaded with the Gear panel. */
export const GEAR_CLASSIC: GearSetting = { main: 'white', trim: 'silver', accent: 'navy', mask: 'white', jersey: 'white', padStyle: 'plain', maskStyle: 'solid' };

/** Hex colours for a gear design (sticks and the mask cage stay dark). */
export function gearColors(s: GearSetting) {
  const P = GEAR_PALETTE;
  return {
    main: P[s.main], trim: P[s.trim], accent: P[s.accent], mask: P[s.mask], jersey: P[s.jersey],
    dark: BASE.gear.dark, stripes: s.padStyle === 'stripes', padStyle: s.padStyle, maskStyle: s.maskStyle,
  };
}

/** A saved gear design, checked slot by slot: anything unknown takes Classic's value. */
export function sanitizeGear(saved: unknown): GearSetting {
  const o = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const out: GearSetting = { ...GEAR_CLASSIC };
  for (const k of GEAR_SLOTS) { const v = o[k]; if (typeof v === 'string' && Object.hasOwn(GEAR_PALETTE, v)) out[k] = v as GearKey; }
  if (typeof o.padStyle === 'string' && (PAD_STYLES_ALL as readonly string[]).includes(o.padStyle)) out.padStyle = o.padStyle as PadStyle;
  if (typeof o.maskStyle === 'string' && (MASK_STYLES_ALL as readonly string[]).includes(o.maskStyle)) out.maskStyle = o.maskStyle as MaskStyle;
  return out;
}
