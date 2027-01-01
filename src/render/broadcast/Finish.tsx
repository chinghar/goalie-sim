import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { NET, RINK } from '../../sim/config';
import { MAX_SKATERS, S_GOALIE, S_PUCK, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../../sim/snapshot';
import { maskShown } from '../../ui/mask';
import { session } from '../../ui/session';
import { useStore } from '../../ui/store';
import { prefersReducedMotion } from '../feedbackConfig';
import { houseLights } from '../homeWin';
import { LOOK, type ArenaPreset } from '../look';
import { camShake } from '../rig';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const F = LOOK.finish;
const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });

const VIEW_POS = `
  uniform sampler2D tDepth; uniform mat4 uInvProj;
  vec3 viewPos(vec2 uv) {
    vec4 p = uInvProj * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  float viewDist(vec2 uv) { float z = texture2D(tDepth, uv).r * 2.0 - 1.0; return -1.0 / (uInvProj[2][3] * z + uInvProj[3][3]) * uInvProj[3][2]; }`;

/** Half-resolution ambient occlusion from the depth buffer: normals come from the nearer depth neighbours. */
const AO_FRAG = `
  varying vec2 vUv; uniform vec2 uTexel; uniform float uScale, uRadius, uStrength;
  ${VIEW_POS}
  void main() {
    vec3 p = viewPos(vUv);
    if (-p.z > 220.0) { gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0); return; }
    vec3 r = viewPos(vUv + vec2(uTexel.x, 0.0)) - p, l = p - viewPos(vUv - vec2(uTexel.x, 0.0));
    vec3 u = viewPos(vUv + vec2(0.0, uTexel.y)) - p, d = p - viewPos(vUv - vec2(0.0, uTexel.y));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    float radPx = clamp(uRadius * uScale / -p.z, 2.0, 70.0);
    float phi = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float occ = 0.0;
    for (int i = 0; i < AO_TAPS; i++) {
      float t = (float(i) + 0.5) / float(AO_TAPS);
      float a = phi + float(i) * 2.3999632;
      vec3 v = viewPos(vUv + vec2(cos(a), sin(a)) * radPx * t * uTexel) - p;
      float vv = dot(v, v);
      float fall = max(0.0, 1.0 - vv / (uRadius * uRadius));
      occ += fall * max(0.0, dot(v, n) - 0.012 + p.z * 0.0009) / (sqrt(vv) + 0.02);
    }
    float ao = clamp(1.0 - uStrength * occ / float(AO_TAPS), 0.0, 1.0);
    gl_FragColor = vec4(ao, 0.0, -p.z, 1.0);
  }`;

const AO_BLUR = `
  varying vec2 vUv; uniform sampler2D tAo; uniform vec2 uDir;
  void main() {
    vec4 c = texture2D(tAo, vUv); float sum = c.r, w = 1.0;
    for (int i = -3; i <= 3; i++) {
      if (i == 0) continue;
      vec4 s = texture2D(tAo, vUv + uDir * float(i));
      float k = exp(-abs(s.b - c.b) * 3.0) * (1.0 - abs(float(i)) * 0.2);
      sum += s.r * k; w += k;
    }
    gl_FragColor = vec4(sum / w, 0.0, c.b, 1.0);
  }`;

/** Bloom: only light brighter than the threshold (lamps, screens, sharp glints), never white ice. */
const BLOOM_DOWN = `
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
  vec3 tap(vec2 o) {
    vec3 c = clamp(texture2D(tSrc, vUv + o * uTexel).rgb, 0.0, 24.0); // smoothed edges can come out below black
    if (uThreshold > 0.0) { float b = max(c.r, max(c.g, c.b)); c *= max(b - uThreshold, 0.0) / max(b, 1e-4); c /= 1.0 + 0.12 * b; }
    return c;
  }
  void main() {
    vec3 c = tap(vec2(0.0)) * 0.25;
    c += (tap(vec2(1.0, 1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, -1.0))) * 0.125;
    c += (tap(vec2(2.0, 0.0)) + tap(vec2(-2.0, 0.0)) + tap(vec2(0.0, 2.0)) + tap(vec2(0.0, -2.0))) * 0.0625;
    gl_FragColor = vec4(c, 1.0);
  }`;
const BLOOM_UP = `
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb * 0.25;
    c += (texture2D(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb + texture2D(tSrc, vUv - uTexel * vec2(1.0, 0.0)).rgb
      + texture2D(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb + texture2D(tSrc, vUv - uTexel * vec2(0.0, 1.0)).rgb) * 0.125;
    c += (texture2D(tSrc, vUv + uTexel).rgb + texture2D(tSrc, vUv - uTexel).rgb
      + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb) * 0.0625;
    gl_FragColor = vec4(c, 1.0);
  }`;

const MOVERS = MAX_SKATERS + 2; // the shooter, the other skaters, the goalie
/**
 * Motion blur (High replays): how far each pixel travelled while the shutter was open, from the camera's move and that of the
 * player it belongs to. The puck and what stands beside it stay sharp.
 */
const STREAKS = `
  uniform mat4 uCam, uBefore; uniform vec4 uMovers[${MOVERS}], uPuck; uniform float uShutter, uAspect, uOwn;
  // 0 on the puck, 1 a little way off: only what stands beside it, not what passes in front.
  float offPuck(vec2 at, float far) {
    vec2 d = at - uPuck.xy; d.x *= uAspect;
    return max(smoothstep(1.0, 2.6, length(d) / uPuck.z), step(0.5, abs(far - uPuck.w)));
  }
  vec2 travel(vec2 at) {
    vec3 e = viewPos(at);
    if (-e.z < uOwn) return vec2(0.0); // your own gloves and pads, seen from the goalie
    vec3 p = (uCam * vec4(e, 1.0)).xyz, moved = vec3(0.0);
    float keep = 1.0, reach = ${(F.streakReachFt ** 2).toFixed(2)};
    if (p.y > 0.06 && p.y < 7.5) for (int i = 0; i < ${MOVERS}; i++) {
      vec2 d = p.xz - uMovers[i].xy; float r = dot(d, d);
      if (r < reach) { reach = r; moved.xz = uMovers[i].zw; keep = i == 0 ? ${F.streakShooter.toFixed(2)} : 1.0; }
    }
    vec4 q = uBefore * vec4(p - moved, 1.0);
    return q.w > 0.1 ? (at - (q.xy / q.w * 0.5 + 0.5)) * uShutter * keep : vec2(0.0);
  }
  float streakPx(vec2 v) { return length(v / uTexel); }
  vec2 capped(vec2 v) { float l = streakPx(v) * uTexel.y; return v * min(1.0, ${F.streak.toFixed(3)} / max(l, 1e-5)); }`;

/** Everything after the scene in one pass: occlusion, bloom, grade, the one tone-mapping step, sRGB and dither. */
const FINAL_FRAG = `
  varying vec2 vUv;
  uniform sampler2D tDiffuse, tAo, tBloom, tSoft; uniform vec3 uWhites, uShade, uLight, uAir; uniform vec4 uLamp; uniform float uGrain; uniform float uContrast, uSaturation, uVignette, uMask, uBloom, uFocus;
  uniform vec2 uClear, uEdge, uTexel;
  ${VIEW_POS}
  #ifdef USE_AO
  ${STREAKS}
  #endif
  #include <tonemapping_pars_fragment>
  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    float soft = 0.0, dark = 0.0;
    if (uMask > 0.5) { float k = smoothstep(1.0, 1.6, length((vUv - 0.5) / uClear)); soft = k * uEdge.x; dark = k * uEdge.y; }
    // Replays only: the background past the play falls gently out of focus.
    if (uFocus > 0.0) soft = max(soft, ${F.focusBlurPx.toFixed(1)} * smoothstep(uFocus, uFocus * 2.2, viewDist(vUv)));
    vec2 streak = vec2(0.0);
    #ifdef USE_AO
    float here = uShutter > 0.0 ? viewDist(vUv) : 0.0, free = uShutter > 0.0 ? offPuck(vUv, here) : 0.0;
    if (free > 0.0) {
      streak = capped(travel(vUv)) * free;
      float px = streakPx(streak);
      if (px > 1.5 && soft < 1.5) {
        vec3 s = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          vec2 at = vUv + streak * ((float(i) + 0.5) / 8.0 - 0.5); float far = viewDist(at);
          // What is nearer never smears into what is behind it, and the puck never smears at all.
          s += far > here - 1.2 && offPuck(at, far) > 0.4 ? max(texture2D(tSoft, at).rgb, 0.0) : c;
        }
        c = mix(c, s / 8.0, smoothstep(1.5, 5.0, px));
      }
    }
    #endif
    if (soft > 0.3) {
      float disc = 1.0 - 0.8 * smoothstep(4.0, 16.0, length(streak / uTexel)); // a long streak hides the focus blur, and its samples must lie in line
      float n = uFocus > 0.0 ? 0.001 + 1.0 - smoothstep(0.3, 1.5, soft) : 1.0; // full blur leaves nothing of the sharp picture
      vec3 s = max(c, 0.0) * n;
      float taps = uFocus > 0.0 ? 8.0 : 16.0; // the half-size copy is smooth already
      for (int i = 0; i < 16; i++) {
        if (float(i) >= taps) break;
        float a = float(i) * 2.3999632, r = sqrt((float(i) + 0.5) / taps);
        vec2 at = vUv + soft * r * disc * uTexel * vec2(cos(a), sin(a)) + streak * ((float(i) + 0.5) / 8.0 - 0.5);
        float w = uFocus > 0.0 ? smoothstep(uFocus * 0.9, uFocus * 1.1, viewDist(at)) : 1.0; // the sharp players in front never smear into it
        s += clamp(uFocus > 0.0 ? texture2D(tSoft, at).rgb : texture2D(tDiffuse, at).rgb, 0.0, 6.0) * w; n += w;
      }
      c = s / n;
    }
    c *= 1.0 - dark;
    #ifdef USE_AO
      float ao = texture2D(tAo, vUv).r;
      c *= mix(vec3(0.05, 0.09, 0.16), vec3(1.0), ao); // cool shadow tint, never pure black
    #endif
    c += texture2D(tBloom, vUv).rgb * uBloom;
    vec2 lamp = (vUv - uLamp.xy) * vec2(uLamp.w, 1.0);
    c += uAir * uLamp.z * exp(-dot(lamp, lamp) * 1.8); // lit air toward the key light
    c *= uWhites;
    c = max((c - 0.18) * uContrast + 0.18, c * 0.25);
    c = max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSaturation), 0.0);
    c *= mix(uShade, uLight, smoothstep(0.02, 0.6, dot(c, vec3(0.2126, 0.7152, 0.0722)))); // cool shade, warm light
    vec2 d = vUv - 0.5;
    c *= 1.0 - uVignette * smoothstep(0.25, 0.75, dot(d, d) * 2.0);
    c = TONE(c);
    gl_FragColor = sRGBTransferOETF(vec4(c, 1.0));
    gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    if (uGrain > 0.0) gl_FragColor.rgb += (fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233)) + uGrain * 91.7) * 43758.5453) - 0.5) * ${LOOK.tone.grain.toFixed(3)};
  }`;

const TONE_FN = { aces: 'ACESFilmicToneMapping', agx: 'AgXToneMapping', neutral: 'NeutralToneMapping' } as const;
const LEVELS = 5;
const LAMP = new THREE.Vector3(-LOOK.keyFrom.back, LOOK.keyFrom.up, LOOK.keyFrom.side).normalize(); // toward the key light
const A = new THREE.Vector3(), V = new THREE.Vector3(); // scratch

/** Takes over rendering: MSAA half-float scene, then occlusion (High), bloom and the final pass. */
export function Finish({ quality, grade = LOOK.grade, ready }: { quality: 'medium' | 'high'; grade?: ArenaPreset['grade']; ready: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);

  const fx = useMemo(() => {
    const high = quality === 'high';
    const rt = (o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    // Only High reads depth afterwards (occlusion, replay focus): elsewhere, keeping it costs a copy of the whole screen.
    const main = rt({ samples: LOOK.msaa, depthBuffer: true, resolveDepthBuffer: high });
    if (high) main.depthTexture = new THREE.DepthTexture(1, 1);
    const ao = high ? [rt(), rt()] : [];
    const bloom = Array.from({ length: LEVELS }, () => rt());
    const soft = high ? rt() : null; // half-size picture the replay focus blurs from, so a busy crowd does not turn to grain
    const invProj = { value: camera.projectionMatrixInverse };
    const aoMat = pass(AO_FRAG, {
      tDepth: { value: main.depthTexture }, uInvProj: invProj, uTexel: { value: new THREE.Vector2() },
      uScale: { value: 1 }, uRadius: { value: F.aoRadius }, uStrength: { value: F.aoStrength },
    }, { defines: { AO_TAPS: F.aoTaps } });
    const blurMat = pass(AO_BLUR, { tAo: { value: null }, uDir: { value: new THREE.Vector2() } });
    const downMat = pass(BLOOM_DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } });
    const upMat = pass(BLOOM_UP, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
    const final = pass(FINAL_FRAG.replace('TONE(', `${TONE_FN[LOOK.toneMapping]}(`), {
      tDiffuse: { value: main.texture }, tAo: { value: ao[0]?.texture ?? null }, tBloom: { value: bloom[0]!.texture }, tSoft: { value: soft?.texture ?? null }, tDepth: { value: main.depthTexture },
      uInvProj: invProj, toneMappingExposure: { value: 1 },
      uWhites: { value: new THREE.Vector3(...grade.whites) }, uContrast: { value: grade.contrast }, uSaturation: { value: grade.saturation }, uVignette: { value: grade.vignette },
      uShade: { value: new THREE.Vector3(...LOOK.tone.shade) }, uLight: { value: new THREE.Vector3(...LOOK.tone.light) },
      uAir: { value: new THREE.Vector3(...LOOK.tone.air) }, uLamp: { value: new THREE.Vector4(0, 0, 0, 1) }, uGrain: { value: 0 },
      uBloom: { value: F.bloom }, uFocus: { value: 0 },
      uShutter: { value: 0 }, uOwn: { value: 0 }, uAspect: { value: 1 }, uCam: { value: camera.matrixWorld }, uBefore: { value: new THREE.Matrix4() },
      uMovers: { value: Array.from({ length: MOVERS }, () => new THREE.Vector4()) }, uPuck: { value: new THREE.Vector4() },
      // Mask view: soft blur and darkening outside the clear oval (0 inside it).
      uMask: { value: 0 }, uClear: { value: new THREE.Vector2(LOOK.mask.clear.rx, LOOK.mask.clear.ry) },
      uEdge: { value: new THREE.Vector2(LOOK.mask.edgeBlur, LOOK.mask.edgeDarken) }, uTexel: { value: new THREE.Vector2(1, 1) },
    }, { defines: high ? { USE_AO: 1 } : {} });
    const last = { sim: null as typeof session.sim, camera: '', world: new THREE.Matrix4(), eye: new THREE.Vector3(), at: new Float32Array(MOVERS * 2) };
    return { high, last, main, ao, bloom, soft, aoMat, blurMat, downMat, upMat, final, quad: new FullScreenQuad() };
  }, [camera, grade, quality]);

  useEffect(() => () => {
    fx.main.depthTexture?.dispose();
    for (const t of [fx.main, ...fx.ao, ...fx.bloom]) t.dispose();
    fx.soft?.dispose();
    for (const m of [fx.aoMat, fx.blurMat, fx.downMat, fx.upMat, fx.final]) m.dispose();
    fx.quad.dispose();
  }, [fx]);

  // Buffers track the drawing buffer: CSS size times pixel ratio.
  useEffect(() => {
    const w = Math.max(1, Math.floor(size.width * dpr)), h = Math.max(1, Math.floor(size.height * dpr));
    fx.main.setSize(w, h);
    for (const t of fx.ao) t.setSize(w >> 1 || 1, h >> 1 || 1);
    fx.soft?.setSize(w >> 1 || 1, h >> 1 || 1);
    fx.bloom.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
    fx.final.uniforms.uTexel.value.set(1 / w, 1 / h);
    fx.aoMat.uniforms.uTexel.value.set(2 / w, 2 / h);
  }, [fx, size, dpr]);

  // Compile every shader before the first frame, off the main thread where the browser can: drawing would wait for each in turn.
  // The arena's first, then again once the players are in.
  const compile = useRef<{ fx: unknown; ready: boolean } | null>(null);
  useFrame((_, dt) => {
    if ((compile.current?.fx !== fx || compile.current.ready !== ready) && scene.environment) { // the arena's light is in place, and so is everything it falls on
      const now = compile.current = { fx, ready };
      scene.userData.compiling = true;
      const done = () => { if (ready && compile.current === now) scene.userData.compiling = false; };
      gl.setRenderTarget(fx.main); // shaders depend on where they draw
      void gl.compileAsync(scene, camera).then(done, done);
      setTimeout(done, LOOK.maxWait.compile * 1000);
      gl.setRenderTarget(null);
    }
    if (scene.userData.compiling || !ready) return;
    if (gl.xr.isPresenting) {
      gl.render(scene, camera);
      return;
    }
    const { main, ao, bloom, soft, aoMat, blurMat, downMat, upMat, final, quad } = fx;
    gl.setRenderTarget(main);
    gl.render(scene, camera);
    if (fx.high) {
      aoMat.uniforms.uScale.value = ao[0]!.height * 0.5 * camera.projectionMatrix.elements[5]!;
      quad.material = aoMat; gl.setRenderTarget(ao[0]!); quad.render(gl);
      quad.material = blurMat;
      blurMat.uniforms.tAo.value = ao[0]!.texture; blurMat.uniforms.uDir.value.set(1 / ao[0]!.width, 0);
      gl.setRenderTarget(ao[1]!); quad.render(gl);
      blurMat.uniforms.tAo.value = ao[1]!.texture; blurMat.uniforms.uDir.value.set(0, 1 / ao[0]!.height);
      gl.setRenderTarget(ao[0]!); quad.render(gl);
    }
    quad.material = downMat;
    for (let i = 0; i < LEVELS; i++) {
      const src = i ? bloom[i - 1]! : main;
      downMat.uniforms.tSrc.value = src.texture;
      downMat.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      downMat.uniforms.uThreshold.value = i ? 0 : F.bloomThreshold;
      gl.setRenderTarget(bloom[i]!); quad.render(gl);
    }
    quad.material = upMat;
    const auto = gl.autoClear;
    gl.autoClear = false;
    for (let i = LEVELS - 1; i > 0; i--) {
      upMat.uniforms.tSrc.value = bloom[i]!.texture;
      upMat.uniforms.uTexel.value.set(1 / bloom[i]!.width, 1 / bloom[i]!.height);
      gl.setRenderTarget(bloom[i - 1]!); quad.render(gl);
    }
    gl.autoClear = auto;
    const st = useStore.getState();
    const u = final.uniforms;
    u.uMask.value = maskShown(st) ? 1 : 0;
    // Where the key light would be on screen, fading out as it goes behind the camera.
    A.copy(LAMP).transformDirection(camera.matrixWorldInverse);
    const ahead = Math.min(1, Math.max(0, -A.z) * 2), e = camera.projectionMatrix.elements;
    u.uLamp.value.set(0.5 + (0.5 * e[0]! * A.x) / Math.max(-A.z, 0.2), 0.5 + (0.5 * e[5]! * A.y) / Math.max(-A.z, 0.2), LOOK.tone.haze * ahead * houseLights(), camera.aspect);
    u.uGrain.value = prefersReducedMotion() ? 0 : 1 + (gl.info.render.frame % 61) / 61;
    u.toneMappingExposure.value = gl.toneMappingExposure;
    // Replays, but not from overhead, where everything is on one plane: sharp up to just past the puck, shooter, goalie and net, soft beyond.
    const p = camera.position, v = session.view;
    u.uFocus.value = fx.high && st.replayActive && st.camera !== 'overhead'
      ? Math.max(Math.hypot(RINK.goalLineX + NET.depth - p.x, p.y, p.z), Math.hypot(v[S_PUCK]! - p.x, v[S_PUCK + 1]! + p.z),
        Math.hypot(v[S_SHOOTER]! - p.x, v[S_SHOOTER + 1]! + p.z), Math.hypot(v[S_GOALIE]! - p.x, v[S_GOALIE + 1]! + p.z)) + F.focusPastFt : 0;
    if (fx.high) {
      const { last } = fx, reel = st.replayActive && !st.settings.a11y.steadyCamera && !prefersReducedMotion();
      // A cut to another camera or back to the start is not a move.
      const on = reel && last.sim === session.sim && last.camera === st.camera && last.eye.distanceTo(p) < 3 && dt > 0;
      u.uShutter.value = on ? Math.min(2, F.shutterS / dt) : 0;
      u.uAspect.value = camera.aspect; u.uOwn.value = st.camera === 'goalie' ? F.streakOwnFt : 0;
      const shake = st.camera === 'goalie' ? camShake : A.set(0, 0, 0);
      // The last frame's camera, shaken as much as this one: an impact shakes the picture but never smears it.
      const before = u.uBefore.value as THREE.Matrix4;
      last.world.elements[12]! += shake.x; last.world.elements[13]! += shake.y; last.world.elements[14]! += shake.z;
      before.copy(last.world).invert().premultiply(camera.projectionMatrix);
      last.world.copy(camera.matrixWorld);
      last.world.elements[12]! -= shake.x; last.world.elements[13]! -= shake.y; last.world.elements[14]! -= shake.z;
      for (let i = 0; i < MOVERS; i++) {
        const o = i === 0 ? S_SHOOTER : i <= MAX_SKATERS ? S_SKATERS + (i - 1) * SKATER_FIELDS : S_GOALIE;
        const off = i > 0 && i <= MAX_SKATERS && v[o + 4] === 0, x = off ? 1e4 : v[o]!, z = off ? 1e4 : -v[o + 1]!;
        const dx = x - last.at[i * 2]!, dz = z - last.at[i * 2 + 1]!, near = dx * dx + dz * dz < 9;
        u.uMovers.value[i].set(x, z, near ? dx : 0, near ? dz : 0);
        last.at[i * 2] = x; last.at[i * 2 + 1] = z;
      }
      A.set(v[S_PUCK]!, v[S_PUCK + 2]!, -v[S_PUCK + 1]!);
      const w = -V.copy(A).applyMatrix4(camera.matrixWorldInverse).z;
      A.project(camera);
      if (w > 0.1) u.uPuck.value.set(A.x * 0.5 + 0.5, A.y * 0.5 + 0.5, (0.085 * camera.projectionMatrix.elements[5]!) / w + 0.002, w); else u.uPuck.value.set(-9, -9, 1, 1);
      last.sim = session.sim; last.camera = st.camera; last.eye.copy(p);
      if (!reel) last.sim = null;
    }
    if (soft && (u.uFocus.value > 0 || u.uShutter.value > 0)) {
      downMat.uniforms.tSrc.value = main.texture; downMat.uniforms.uTexel.value.set(1 / main.width, 1 / main.height); downMat.uniforms.uThreshold.value = 0;
      quad.material = downMat; gl.setRenderTarget(soft); quad.render(gl);
    }
    quad.material = final; gl.setRenderTarget(null); quad.render(gl);
  }, 1);
  return null;
}
