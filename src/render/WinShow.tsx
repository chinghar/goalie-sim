import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RINK } from '../sim/config';
import { useStore } from '../ui/store';
import { resolveCrowdKits } from './broadcast/bowl';
import { SEAT_STRIDE, seatLayout } from './broadcast/seats';
import { ribbonTexture, scoreboardTexture } from './broadcast/upper';
import { prefersReducedMotion } from './feedbackConfig';
import { homeWinAge, showLevel } from './homeWin';
import { LOOK } from './look';

const W = LOOK.homeWin;
const f = (v: number) => v.toFixed(2);

// Everything is worked out on the graphics card from the age of the show; three draw calls, none of them outside it.

/** Where spotlight `i` points, in feet on the ice: each wanders on its own. */
const AIM = `
  attribute float aI; uniform float uAge, uMove; uniform vec3 uTeam, uTrim; varying vec3 vTint;
  vec2 aim() { float t = uAge * uMove * 0.55 + aI * 1.7; return vec2(sin(t * 0.83 + aI) * 82.0, sin(t * 1.21 + aI * 2.3) * 34.0); }
  vec3 tint() { return mod(aI, 2.0) < 0.5 ? uTeam : uTrim; }`;

/** The home team's show after a win: spotlights in its colours, confetti, phones and cameras flashing in the stands, and the news on the `screen` and the `ribbon`. */
export function HomeWin({ pieces, screen, ribbon }: { pieces: number; screen: THREE.MeshBasicMaterial; ribbon: THREE.MeshBasicMaterial }) {
  const teamColors = useStore((s) => s.teamColors);
  const show = useMemo(() => {
    const uniforms = {
      uAge: { value: 0 }, uLevel: { value: 0 }, uMove: { value: 1 }, uHeight: { value: 720 },
      uTeam: { value: new THREE.Color() }, uTrim: { value: new THREE.Color() },
    };
    const mat = (vertexShader: string, fragmentShader: string, glows = true) => new THREE.ShaderMaterial({
      uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide, transparent: glows, depthWrite: !glows, blending: glows ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const many = (base: THREE.BufferGeometry, n: number, attrs: Record<string, [number, (i: number, o: Float32Array) => void]>) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
      for (const [k, [size, fill]] of Object.entries(attrs)) {
        const all = new Float32Array(n * size);
        for (let i = 0; i < n; i++) fill(i, all.subarray(i * size, (i + 1) * size));
        g.setAttribute(k, new THREE.InstancedBufferAttribute(all, size));
      }
      g.instanceCount = n;
      return g;
    };
    const rnd = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
    const index: [number, (i: number, o: Float32Array) => void] = [1, (i, o) => { o[0] = i; }];
    const beams = new THREE.Mesh(many(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true), W.spots, { aI: index }), mat(`${AIM}
      varying float vDown, vFace;
      void main() {
        float side = mod(aI, 2.0) < 0.5 ? -1.0 : 1.0;
        vec3 lamp = vec3((floor(aI / 2.0) - ${f((W.spots / 2 - 1) / 2)}) * ${f(150 / (W.spots / 2))}, ${f(W.lampFt)}, side * 46.0);
        vec2 to = aim(); vDown = 0.5 - position.y; vTint = tint();
        vec3 p = mix(lamp, vec3(to.x, 0.0, to.y), vDown) + vec3(position.x, 0.0, position.z) * mix(0.5, ${f(W.spotFt)}, vDown), v = normalize(cameraPosition - p);
        vFace = abs(dot(normalize(vec3(position.x, 0.0, position.z)), normalize(vec3(v.x, 0.0, v.z))));
        vFace *= smoothstep(6.0, 24.0, distance(cameraPosition, p)); // one that passes over the player does not blind them
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`, `uniform float uLevel; varying vec3 vTint; varying float vDown, vFace;
      void main() { gl_FragColor = vec4(vTint * vFace * vFace * mix(1.0, 0.35, vDown) * uLevel * ${f(W.beam)}, 1.0); }`));
    const pools = new THREE.Mesh(many(new THREE.PlaneGeometry(2, 2), W.spots, { aI: index }), mat(`${AIM}
      varying vec2 vAt, vIce;
      void main() {
        vec2 to = aim(); vAt = position.xy; vTint = tint(); vIce = to + position.xy * ${f(W.spotFt * 1.3)};
        gl_Position = projectionMatrix * viewMatrix * vec4(vIce.x, 0.03, vIce.y, 1.0);
      }`, `uniform float uLevel; varying vec3 vTint; varying vec2 vAt, vIce;
      void main() {
        vec2 q = abs(vIce) - vec2(${f(RINK.halfLength - RINK.cornerRadius)}, ${f(RINK.halfWidth - RINK.cornerRadius)});
        if (length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) > ${f(RINK.cornerRadius)}) discard; // on the ice only
        gl_FragColor = vec4(vTint * smoothstep(1.0, 0.3, length(vAt)) * uLevel * ${f(W.pool)}, 1.0);
      }`));
    // Confetti falls from the roof, turning over, and lies where it lands.
    const confetti = new THREE.Mesh(many(new THREE.PlaneGeometry(1, 1), pieces, {
      aFrom: [4, (i, o) => { // half of it near the player's end
        const near = i % 2 === 0;
        o[0] = near ? 34 + rnd(i) * 60 : (rnd(i) * 2 - 1) * 94; o[1] = (rnd(i + 0.3) * 2 - 1) * 39; o[2] = rnd(i + 0.6) ** 1.4 * W.confettiS; o[3] = rnd(i + 0.9);
      }],
    }), mat(`attribute vec4 aFrom; uniform float uAge, uHeight; uniform vec3 uTeam, uTrim; varying vec3 vTint; varying float vLight;
      void main() {
        float t = uAge - aFrom.z, r = aFrom.w, y = 56.0 - t * (5.5 + 3.5 * r), lies = step(y, 0.04);
        float fell = min(t, 56.0 / (5.5 + 3.5 * r)), a = fell * (3.0 + 5.0 * fract(r * 7.0)) + r * 40.0, b = r * 90.0 + fell;
        vec2 q = abs(aFrom.xy) - vec2(${f(RINK.halfLength - RINK.cornerRadius - 1)}, ${f(RINK.halfWidth - RINK.cornerRadius - 1)});
        if (t < 0.0 || length(max(q, 0.0)) > ${f(RINK.cornerRadius - 2)}) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        vec3 at = vec3(aFrom.x + sin(fell * 1.3 + r * 30.0) * 1.1, max(y, 0.03 + 0.02 * r), aFrom.y + cos(fell * 1.1 + r * 50.0) * 1.1);
        vec3 n = mix(vec3(sin(a) * cos(b), cos(a), sin(a) * sin(b)), vec3(0.0, 1.0, 0.0), lies), u = normalize(cross(n, vec3(cos(b), 0.11, sin(b)))), w = cross(n, u);
        vec4 mv = viewMatrix * vec4(at, 1.0);
        float least = -mv.z * 2.6 / (projectionMatrix[1][1] * uHeight), size = max(${f(W.pieceFt)}, least); // never thinner than a pixel
        vTint = r < 0.4 ? uTeam : r < 0.75 ? uTrim : vec3(0.9);
        vLight = 0.45 + 0.75 * abs(n.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(at + (u * position.x + w * position.y * 0.6) * size, 1.0);
      }`, `varying vec3 vTint; varying float vLight;
      void main() { gl_FragColor = vec4(vTint * vLight, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`, false));
    const seats = seatLayout(W.phones);
    const phones = new THREE.Mesh(many(new THREE.PlaneGeometry(1, 1), W.phones, {
      aSeat: [4, (i, o) => { const k = i * SEAT_STRIDE; o[0] = seats[k]!; o[1] = seats[k + 2]! + 4.6; o[2] = -seats[k + 1]!; o[3] = rnd(i + 0.5); }],
    }), mat(`attribute vec4 aSeat; uniform float uAge, uHeight, uMove; varying vec2 vAt; varying float vOn;
      void main() {
        float r = aSeat.w, each = 1.6 + 3.0 * fract(r * 13.0), u = mod(uAge + r * 60.0, each);
        vOn = r < 0.45 ? 0.55 + 0.25 * sin(uAge * 2.0 * uMove + r * 80.0) : uMove * smoothstep(0.0, 0.03, u) * smoothstep(0.16, 0.05, u) * 2.2; // phones held up, and cameras
        vec4 mv = viewMatrix * vec4(aSeat.x + sin(uAge * 1.9 * uMove + r * 50.0) * 0.5, aSeat.y, aSeat.z, 1.0);
        mv.xy += position.xy * max(${f(W.phoneFt)}, -mv.z * 7.0 / (projectionMatrix[1][1] * uHeight));
        vAt = position.xy * 2.0;
        gl_Position = projectionMatrix * mv;
      }`, `uniform float uLevel; varying vec2 vAt; varying float vOn;
      void main() { float d = max(0.0, 1.0 - length(vAt)); gl_FragColor = vec4(vec3(0.85, 0.93, 1.0) * d * d * vOn * uLevel * ${f(W.phone)}, 1.0); }`));
    const all = [beams, pools, confetti, phones];
    const group = new THREE.Group();
    for (const m of all) { m.frustumCulled = false; group.add(m); }
    beams.renderOrder = pools.renderOrder = phones.renderOrder = 3;
    group.visible = false;
    return { group, uniforms, confetti, all, lights: [beams, pools, phones] };
  }, [pieces]);
  useEffect(() => () => { for (const m of show.all) { m.geometry.dispose(); m.material.dispose(); } }, [show]);
  const news = useMemo(() => {
    const on = [scoreboardTexture('HOME TEAM', 'WINS!'), ribbonTexture(['HOME TEAM WINS', 'WHAT A GAME', 'HOME TEAM WINS', 'MAKE SOME NOISE'])] as const;
    return { on, off: [screen.map, ribbon.map] as const };
  }, [screen, ribbon]);
  useEffect(() => () => { screen.map = news.off[0]; ribbon.map = news.off[1]; for (const t of news.on) t.dispose(); }, [news, screen, ribbon]);
  useEffect(() => {
    const kits = resolveCrowdKits(teamColors), { uTeam, uTrim } = show.uniforms;
    // Light cannot be dark: a navy or black team's spotlights are its colour at full strength.
    for (const [u, c] of [[uTeam, kits.homeBase], [uTrim, kits.homeTrim]] as const) { u.value.set(c); u.value.multiplyScalar(1 / Math.max(0.05, u.value.r, u.value.g, u.value.b)); }
  }, [show, teamColors]);
  useFrame(({ gl, size }) => {
    const age = homeWinAge(), { uniforms, group } = show;
    group.visible = age >= 0;
    const shown = showLevel(age) > 0 ? news.on : news.off;
    screen.map = shown[0]; ribbon.map = shown[1];
    if (age < 0) return;
    const still = prefersReducedMotion(), level = showLevel(age);
    uniforms.uAge.value = age;
    uniforms.uLevel.value = level;
    uniforms.uMove.value = still ? 0 : 1;
    uniforms.uHeight.value = size.height * gl.getPixelRatio();
    show.confetti.visible = !still;
    for (const m of show.lights) m.visible = level > 0;
  });
  return <primitive object={show.group} />;
}
