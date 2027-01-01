import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RINK } from '../../sim/config';
import { session } from '../../ui/session';
import { useStore } from '../../ui/store';
import { toThree } from '../coords';
import { FEEDBACK, prefersReducedMotion } from '../feedbackConfig';
import { feedbackState } from '../feedbackState';
import { homeWinAge, homeWinLevel } from '../homeWin';
import { box, merge } from '../gear';
import { LOOK } from '../look';
import { bowlGlsl, resolveCrowdKits } from './bowl';
import { notReflected } from './Ice';
import { SHOULDER_Y, spectator } from './people';
import { SEAT_STRIDE, seatLayout } from './seats';

const C = LOOK.crowd;

export { resolveCrowdKits, type CrowdKits, type TeamColorsInput } from './bowl';

/** Deterministic ~90% home / ~10% away fan allegiance with realistic small away-fan pockets. */
export function isHomeFan(index: number, section: number, tier: number): boolean {
  const pocket = hash01(section * 19 + tier * 41 + 11);
  const fanRoll = hash01(index * 7.31 + 29);
  // Two small visiting-fan pockets (~28% away inside those pockets), ~7% scattered away elsewhere -> ~90% home overall.
  const awayChance = pocket > 0.86 ? 0.28 : 0.072;
  return fanRoll >= awayChance;
}

/** Deterministic hash in 0..1 for assigning cheering pockets and individual fan cadence. */
function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Very dark team colours (navy, black) would vanish in the dim stands: lift them, keeping the hue. */
const vivid = (c: THREE.Color) => {
  const top = Math.max(c.r, c.g, c.b);
  return top < 0.22 ? c.multiplyScalar(0.22 / Math.max(top, 0.02)) : c;
};
const SKINS = ['#e3b79a', '#d3a07e', '#b57f5c', '#8a5a3c', '#5b3a28'].map((c) => new THREE.Color(c));
const HAIRS = ['#15110f', '#2a1c14', '#4a3020', '#7a5836', '#a8895a', '#8b8b8d'].map((c) => new THREE.Color(c));
const COATS = C.palette.map((c) => new THREE.Color(c));
const hasHat = (i: number) => hash01(i * 11.9 + 6) > 0.68;
const SECTORS = 20; // around the bowl, each split into lower and upper rows: small enough to skip those off screen

const VERTEX = `
  attribute vec2 aPart; attribute vec4 aCheer; attribute vec3 aTrim; attribute vec3 aSkin; attribute vec3 aHair; attribute vec4 aLook;
  uniform float uTime, uFlash, uGoalAge, uCheer, uEnergy, uOtWin, uCheerTeam;
  varying vec3 vBody; varying vec3 vTrim; varying vec3 vShade; varying vec2 vPart;
`;

/** Envelope (0..0.48) for a brief home-crowd celebration ripple after a home-goalie save. */
export function computeSaveCheer(elapsedMs: number): number {
  const dur = 1350;
  if (elapsedMs < 0 || elapsedMs >= dur) return 0;
  const attack = Math.min(1, elapsedMs / 100);
  const fade = elapsedMs < 350 ? 1 : 1 - (elapsedMs - 350) / (dur - 350);
  return 0.48 * attack * fade * fade;
}

/** How hard the crowd celebrates a goal: up at once, then slowly down until everyone is calm. */
export function computeGoalCheer(elapsedMs: number): number {
  const { goalFullMs, goalCheerMs } = FEEDBACK.crowdFlash;
  if (elapsedMs < 0 || elapsedMs >= goalCheerMs) return 0;
  const attack = Math.min(1, elapsedMs / 120), u = Math.max(0, (elapsedMs - goalFullMs) / (goalCheerMs - goalFullMs));
  return attack * (1 - u * u * (3 - 2 * u));
}

/**
 * Spectators in sectors: each is one draw call, skipped when off screen, with a finer mesh when near. Per person: build,
 * pose, skin, hair or hat, jersey design; idle sway, sectioned goal cheering, and brief home-goalie save celebrations.
 */
export function Crowd({ count, fill, nearFt, light }: { count: number; fill: number; nearFt: readonly [number, number]; light: number }) {
  const teamColors = useStore((s) => s.teamColors);
  const uTime = useMemo(() => ({ value: 0 }), []);
  const uFlash = useMemo(() => ({ value: 0 }), []);
  const uGoalAge = useMemo(() => ({ value: -1 }), []);
  const uCheer = useMemo(() => ({ value: 0 }), []);
  const uEnergy = useMemo(() => ({ value: 0 }), []);
  const uOtWin = useMemo(() => ({ value: 0 }), []);
  const uCheerTeam = useMemo(() => ({ value: -1 }), []); // 1 = home goal, 0 = away goal, -1 = none

  const crowd = useMemo(() => {
    const shapes = [spectator(0.17), spectator(0.28), spectator(0.44)];
    const seats = seatLayout(count);
    const mat = new THREE.MeshLambertMaterial();
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uTime, uFlash, uGoalAge, uCheer, uEnergy, uOtWin, uCheerTeam });
      sh.vertexShader = VERTEX + bowlGlsl(light) + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          float ph = aCheer.z;
          float crowdTeam = uCheerTeam < -0.5 ? 0.0 : (uCheerTeam > 0.5 ? aCheer.w : (1.0 - aCheer.w));
          float crowdMag = mix(aCheer.x, 1.0, uOtWin) * crowdTeam;
          float wave = uCheer * crowdMag * smoothstep(0.0, 0.28, max(0.0, uGoalAge - aCheer.y));
          // Arms turn about the shoulder: resting in the lap, or up in the air for a goal.
          float isArm = aPart.x > 0.5 && aPart.x < 1.5 || (aPart.x > 1.5 && aPart.x < 2.5 && position.y < 2.4) ? 1.0 : 0.0;
          float up = isArm * (aLook.y * (1.0 - wave) + wave * (1.95 + 0.35 * sin(uGoalAge * 11.0 + ph)));
          float cu = cos(up), su = sin(up);
          objectNormal.xy = mat2(cu, su, -su, cu) * objectNormal.xy;
          // Heads look about: hair, hat and face turn together.
          float isHead = step(3.02, position.y) * step(1.5, aPart.x) + step(5.5, aPart.x) * step(position.y, 3.02);
          float ct = cos(aLook.w * isHead), st = sin(aLook.w * isHead);
          objectNormal.xz = mat2(ct, st, -st, ct) * objectNormal.xz;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed.y -= ${SHOULDER_Y.toFixed(2)} * isArm;
          transformed.xy = mat2(cu, su, -su, cu) * transformed.xy;
          transformed.y += ${SHOULDER_Y.toFixed(2)} * isArm;
          transformed.xz = mat2(ct, st, -st, ct) * transformed.xz;
          // Caps and long hair: only on those who have them.
          if (aPart.x > 5.5 ? aLook.z < 1.5 : aPart.x > 4.5 && abs(aLook.z - 1.0) > 0.5) transformed = vec3(0.0, 3.4, 0.0);
          // Some sit up, some slouch or lean on their knees.
          float hunch = fract(ph * 7.3), above = smoothstep(1.4, 3.0, position.y);
          transformed.y -= above * 0.32 * hunch * (1.0 - wave);
          transformed.x += above * 0.42 * max(0.0, hunch - 0.55) * 2.0 * (1.0 - wave);
          // Heads get up a little when scoring pressure peaks (uEnergy > 0.62).
          float standLift = wave * (0.8 + uOtWin * 0.2) + smoothstep(0.62, 0.98, uEnergy) * aCheer.x * 0.28;
          float jump = wave * abs(sin(uGoalAge * 10.5 + ph * 1.7)) * (0.5 + uOtWin * 0.22);
          float lean = max(0.0, transformed.y - 1.3);
          transformed.z += sin(uTime * (0.9 + uEnergy * 1.4) + ph) * (0.03 + uEnergy * 0.05) * lean + wave * sin(uGoalAge * 13.0 + ph) * 0.1 * lean;
          transformed.x += sin(uTime * 0.6 + ph * 3.0) * 0.03 * lean + sin(ph * 5.0) * 0.08 * lean;
          transformed.y += standLift + jump + uFlash * crowdTeam * 0.2;
          vBody = position; vTrim = aTrim; vPart = vec2(aPart.x, aLook.x);
          float seatY = instanceMatrix[3].y;
          // Bodies shade each other: darker towards the feet and in creases.
          vShade = vec3(bowlLight(seatY) * mix(0.45, 1.0, aPart.y) * mix(mix(0.5, ${C.upper.shade.toFixed(2)}, smoothstep(8.0, 20.0, seatY)), 1.0, smoothstep(0.8, 2.7, position.y)));
          vShade *= 1.0 + vec3(0.85, 0.45, 0.35) * uFlash * crowdTeam + vec3(0.40, 0.30, 0.2) * wave;`)
        .replace('#include <color_vertex>', `
          vec3 base = instanceColor * mix(1.0, ${C.upper.clothes.toFixed(2)}, smoothstep(6.0, 16.0, instanceMatrix[3].y)); // up there only faces would catch the light
          vColor = vec4(aPart.x < 1.5 ? base : aPart.x < 2.5 ? aSkin : aPart.x < 3.5 || aPart.x > 4.5 ? aHair : mix(vec3(0.018, 0.022, 0.034), vec3(0.05, 0.043, 0.035), step(0.6, fract(aCheer.z * 3.1))), 1.0);`);
      sh.fragmentShader = `varying vec3 vBody; varying vec3 vTrim; varying vec3 vShade; varying vec2 vPart;\n${sh.fragmentShader}`
        .replace('#include <color_fragment>', `#include <color_fragment>
          // Jersey designs: hem and sleeve stripes, a yoke, or plain with a scarf. Blended out where they would flicker.
          float w = fwidth(vBody.y) + 0.015, keep = 1.0 - smoothstep(0.12, 0.3, w), y = vBody.y;
          float torso = 1.0 - step(0.5, vPart.x), arm = step(0.5, vPart.x) * (1.0 - step(1.5, vPart.x));
          #define BAND(a, b) (smoothstep(a - w, a + w, y) - smoothstep(b - w, b + w, y))
          float mark = vPart.y < 0.45 ? torso * BAND(1.55, 1.78) + arm * BAND(2.15, 2.38)
            : vPart.y < 0.7 ? torso * smoothstep(2.62 - w, 2.62 + w, y) + arm * smoothstep(2.6 - w, 2.6 + w, y)
            : vPart.y < 0.85 ? torso * (BAND(2.82, 3.1) + (1.0 - smoothstep(0.08, 0.1 + w, abs(vBody.z - 0.12))) * step(0.0, vBody.x)) : 0.0;
          diffuseColor.rgb = mix(diffuseColor.rgb, vTrim, clamp(mark, 0.0, 1.0) * mix(0.25, 1.0, keep));
          // Eyes, brows and mouth, close up only.
          float face = step(1.5, vPart.x) * (1.0 - step(2.5, vPart.x)) * step(0.16, vBody.x) * step(3.0, y) * keep;
          float side = abs(vBody.z);
          float eye = smoothstep(1.0 + w * 9.0, 1.0 - w * 9.0, length(vec2((side - 0.11) / 0.045, (y - 3.56) / 0.028)));
          float brow = smoothstep(1.0 + w * 9.0, 1.0 - w * 9.0, length(vec2((side - 0.11) / 0.075, (y - 3.635) / 0.018)));
          float mouth = smoothstep(1.0 + w * 9.0, 1.0 - w * 9.0, length(vec2(side / 0.085, (y - 3.34) / 0.018)));
          diffuseColor.rgb *= 1.0 - face * clamp(0.85 * eye + 0.55 * brow + 0.5 * mouth, 0.0, 0.9);
          diffuseColor.rgb *= vShade;`);
    };
    mat.customProgramCacheKey = () => `crowd${light}`;

    // Who sits where: first the seats taken (busier low down when the building is not full), then sectors.
    const groups: number[][] = Array.from({ length: SECTORS * 2 }, () => []);
    const at = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const o = i * SEAT_STRIDE;
      toThree(seats[o]!, seats[o + 1]!, seats[o + 2]!, at);
      if (hash01(i * 2.71 + 3) > (fill < 1 ? fill * (1.3 - at.y / 42) : C.packed)) continue;
      const sec = Math.min(SECTORS - 1, Math.floor(((Math.atan2(at.z, at.x) + Math.PI) / (Math.PI * 2)) * SECTORS));
      groups[sec * 2 + (at.y > 10 ? 1 : 0)]!.push(i);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), upAxis = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3();
    const sectors = groups.filter((g) => g.length).map((ids) => {
      const n = ids.length;
      const cheer = new Float32Array(n * 4), skin = new Float32Array(n * 3), hair = new Float32Array(n * 3), look = new Float32Array(n * 4);
      const trim = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      const hairAttr = new THREE.InstancedBufferAttribute(hair, 3);
      const shared: Record<string, THREE.InstancedBufferAttribute> = {
        aCheer: new THREE.InstancedBufferAttribute(cheer, 4), aSkin: new THREE.InstancedBufferAttribute(skin, 3), aHair: hairAttr,
        aLook: new THREE.InstancedBufferAttribute(look, 4), aTrim: trim,
      };
      const geos = shapes.map((base) => {
        const g = new THREE.BufferGeometry();
        g.setIndex(base.index);
        for (const [k, v] of Object.entries(base.attributes)) g.setAttribute(k, v);
        for (const [k, v] of Object.entries(shared)) g.setAttribute(k, v);
        return g;
      });
      const mesh = new THREE.InstancedMesh(geos[2]!, mat, n);
      ids.forEach((i, j) => {
        const o = i * SEAT_STRIDE;
        toThree(seats[o]!, seats[o + 1]!, seats[o + 2]!, at);
        // ~18 sections in two tiers erupt separately on a goal; away fans always stand for theirs.
        const sec = Math.floor(((Math.atan2(at.z, at.x) + Math.PI) / (Math.PI * 2)) * 18), tier = at.y > 12 ? 1 : 0;
        const noise = hash01(i * 1.37 + 19), home = isHomeFan(i, sec, tier);
        cheer[j * 4] = !home ? 0.78 + noise * 0.22
          : hash01(sec * 13 + tier * 37 + 5) > 0.36 ? (noise > 0.12 ? 0.74 + noise * 0.26 : 0.25) : (noise > 0.78 ? 0.82 : 0.22);
        // The wave runs outward from the player's net over about 0.45 s.
        cheer[j * 4 + 1] = Math.min(1, Math.max(0, (RINK.goalLineX - at.x) / (RINK.halfLength * 2))) * 0.42 + noise * 0.08;
        cheer[j * 4 + 2] = noise * Math.PI * 2;
        cheer[j * 4 + 3] = home ? 1 : 0;
        SKINS[Math.floor(hash01(i * 6.1 + 2) ** 1.5 * SKINS.length)]!.toArray(skin, j * 3);
        HAIRS[Math.floor(hash01(i * 8.3 + 4) * HAIRS.length)]!.toArray(hair, j * 3);
        look[j * 4] = hash01(i * 3.7 + 31);
        const pose = hash01(i * 5.3 + 41);
        look[j * 4 + 1] = pose > 0.93 ? 1.1 + pose * 0.4 : pose > 0.8 ? 0.75 : pose * 0.35; // a few hold a drink or a phone up
        look[j * 4 + 2] = hasHat(i) ? 1 : hash01(i * 12.7 + 8) < 0.3 ? 2 : 0;
        look[j * 4 + 3] = (hash01(i * 6.7 + 15) - 0.5) * (hash01(i * 9.7 + 21) > 0.8 ? 1.9 : 0.6); // most watch the play, some talk to a neighbour
        const child = hash01(i * 7.7 + 9) > 0.93 ? 0.8 : 1, wide = 0.9 + hash01(i * 5.7 + 13) * 0.2;
        sc.set(wide, child * (0.93 + hash01(i * 3.1 + 7) * 0.13), wide);
        m.compose(at, q.setFromAxisAngle(upAxis, seats[o + 3]! + (hash01(i * 2.3 + 3) - 0.5) * 0.7), sc);
        mesh.setMatrixAt(j, m);
      });
      mesh.computeBoundingSphere();
      mesh.boundingSphere!.radius += 2; // room to stand and jump
      return { mesh, geos, ids, cheer, trim, hairAttr, hairs: hair.slice() };
    });
    const group = new THREE.Group();
    group.add(...sectors.map((x) => x.mesh));
    return { group, sectors, mat, shapes };
  }, [count, fill, light, uTime, uFlash, uGoalAge, uCheer, uEnergy, uOtWin, uCheerTeam]);

  // About 90% home and 10% away colours, always vivid, updating live on team change. Some wear the trim colour or a team hat.
  // Layout effect: the shader needs the colours to exist before the first frame compiles it.
  useLayoutEffect(() => {
    const kits = resolveCrowdKits(teamColors);
    const set = [kits.awayBase, kits.awayTrim, kits.homeBase, kits.homeTrim].map((c) => vivid(new THREE.Color(c)));
    const pale = (c: THREE.Color) => c.r + c.g + c.b > 2.3;
    // Faded by the wash and the dim light. Bright trim colours fade most: nothing up here may glow.
    for (const c of set) { const grey = (c.r + c.g + c.b) / 3, f = Math.min(0.7, C.fade + Math.max(0, Math.max(c.r, c.g, c.b) - 0.5) * 0.6); c.lerp(new THREE.Color(grey, grey, grey), f).multiplyScalar(1 - f * 0.4); }
    const white = new THREE.Color('#b9c0c8'), col = new THREE.Color(), hat = new THREE.Color();
    for (const { mesh, ids, cheer, trim, hairAttr, hairs } of crowd.sectors) {
      ids.forEach((i, j) => {
        const k = cheer[j * 4 + 3]! * 2, base = set[k]!, second = set[k + 1]!;
        const r = hash01(i * 4.17 + 53), swap = r > 0.86 && !pale(second);
        // About half wear team shirts; the rest wear coats.
        const fan = hash01(i * 15.1 + 27) < C.shirts;
        col.copy(fan ? (swap ? second : base) : COATS[Math.floor(hash01(i * 16.3 + 2) * COATS.length)]!);
        col.multiplyScalar(0.62 + hash01(i * 9.13 + 17) * 0.45);
        mesh.setColorAt(j, col);
        const t = !fan ? col : r < 0.45 ? white : swap ? base : second;
        trim.setXYZ(j, t.r, t.g, t.b);
        if (hasHat(i)) { hat.copy(r < 0.4 ? base : COATS[Math.floor(hash01(i * 7.9 + 3) * COATS.length)]!).multiplyScalar(0.7); hairAttr.setXYZ(j, hat.r, hat.g, hat.b); }
        else hairAttr.setXYZ(j, hairs[j * 3]!, hairs[j * 3 + 1]!, hairs[j * 3 + 2]!);
      });
      mesh.instanceColor!.needsUpdate = true;
      trim.needsUpdate = true;
      hairAttr.needsUpdate = true;
    }
  }, [crowd, teamColors]);

  useEffect(() => {
    notReflected.add(crowd.group);
    return () => {
      notReflected.delete(crowd.group);
      for (const { mesh, geos } of crowd.sectors) { mesh.dispose(); for (const g of geos) g.dispose(); }
      for (const g of crowd.shapes) g.dispose();
      crowd.mat.dispose();
    };
  }, [crowd]);

  useFrame((s) => {
    for (const { mesh, geos } of crowd.sectors) {
      const b = mesh.boundingSphere!;
      const d = s.camera.position.distanceTo(b.center) - b.radius;
      mesh.geometry = geos[d < nearFt[0] ? 0 : d < nearFt[1] ? 1 : 2]!;
    }
    uTime.value = s.clock.elapsedTime;
    const reduced = prefersReducedMotion();
    uEnergy.value = reduced || session.paused ? 0 : session.crowdEnergy;
    const show = reduced || session.paused ? 0 : homeWinLevel();
    if (show > 0) { // the home team has won: everyone is up until the show is over
      uCheerTeam.value = uOtWin.value = 1;
      uFlash.value = 0;
      uGoalAge.value = homeWinAge() + 0.3;
      uCheer.value = show;
      return;
    }
    // In overtime 'home' is the player's team, which may be the visitors here.
    const { ot, teamColors: kits } = useStore.getState(), won = session.otActive ? ot?.winner : null;
    const otWinner = !won ? null : (won === 'home') === !kits?.your.isWhite ? 'home' : 'away';
    const otWin = !!otWinner;
    const isGoal = feedbackState.kind === 'goal' || otWin;
    const isHomeSave = !isGoal && feedbackState.kind === 'save' && feedbackState.savingTeam === 'home';
    const scorer = otWinner ?? feedbackState.scoringTeam;
    if (isGoal && !reduced && !session.paused) {
      // Home crowd ONLY erupts when the home team scores; away goals only animate the ~10% away fans.
      uCheerTeam.value = scorer ? (scorer === 'home' ? 1 : 0) : -1;
      uOtWin.value = otWin && scorer === 'home' ? 1 : 0;
      const elapsed = performance.now() - feedbackState.t0;
      uFlash.value = elapsed >= 0 && elapsed < FEEDBACK.crowdFlash.durationMs
        ? Math.sin((elapsed / FEEDBACK.crowdFlash.durationMs) * Math.PI) * FEEDBACK.crowdFlash.boost
        : 0;
      if (elapsed >= 0) {
        uGoalAge.value = elapsed * 0.001;
        uCheer.value = computeGoalCheer(elapsed);
      } else if (otWin) {
        uGoalAge.value = Math.max(0.3, uGoalAge.value + 0.016);
        uCheer.value = 1;
      }
    } else if (isHomeSave && !reduced && !session.paused) {
      // Brief, restrained home-crowd cheer ripple when the home goalie makes a save (no red goal flash).
      const elapsed = performance.now() - feedbackState.t0;
      const saveAmp = computeSaveCheer(elapsed);
      uFlash.value = 0;
      uOtWin.value = 0;
      if (saveAmp > 0) {
        uCheerTeam.value = 1;
        uGoalAge.value = elapsed * 0.001;
        uCheer.value = saveAmp;
      } else {
        uCheerTeam.value = -1;
        uGoalAge.value = -1;
        uCheer.value = 0;
      }
    } else {
      uCheerTeam.value = -1;
      uOtWin.value = 0;
      if (uFlash.value !== 0 || uCheer.value !== 0) {
        uFlash.value = 0;
        uGoalAge.value = -1;
        uCheer.value = 0;
      }
    }
  });

  return <primitive object={crowd.group} />;
}

/** Folding seats under everyone (and on show when the building is empty). One draw call. */
export function Seats({ count, colors, light }: { count: number; colors: readonly [string, string]; light: number }) {
  const { mesh, geo, mat } = useMemo(() => {
    const geo = merge([box(0.16, 1.5, 1.42, -0.55, 2.05, 0, '#ffffff'), box(1.15, 0.2, 1.36, 0.05, 1.06, 0, '#c9c9c9'), box(0.9, 0.9, 0.1, -0.1, 0.5, 0.6, '#3a3d42')]);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = bowlGlsl(light) + sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n vColor.rgb *= bowlLight(instanceMatrix[3].y) * mix(0.3, 1.0, smoothstep(0.6, 2.4, position.y));');
    };
    mat.customProgramCacheKey = () => `seats${light}`;
    const seats = seatLayout(count), mesh = new THREE.InstancedMesh(geo, mat, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), at = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const pair = colors.map((c) => new THREE.Color(c)), row = LOOK.stands.rows;
    for (let i = 0; i < count; i++) {
      const o = i * SEAT_STRIDE;
      toThree(seats[o]!, seats[o + 1]!, seats[o + 2]!, at);
      mesh.setMatrixAt(i, m.compose(at, q.setFromAxisAngle(up, seats[o + 3]!), one));
      mesh.setColorAt(i, pair[(i % row) % 2]!);
    }
    return { mesh, geo, mat };
  }, [count, colors, light]);
  useEffect(() => {
    notReflected.add(mesh);
    return () => { notReflected.delete(mesh); mesh.dispose(); geo.dispose(); mat.dispose(); };
  }, [mesh, geo, mat]);
  return <primitive object={mesh} />;
}
