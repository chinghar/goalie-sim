import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { maskShown } from '../../ui/mask';
import { useStore } from '../../ui/store';
import { LOOK, type ArenaPreset } from '../look';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uWhites: { value: new THREE.Vector3(...LOOK.grade.whites) },
    uContrast: { value: LOOK.grade.contrast },
    uSaturation: { value: LOOK.grade.saturation },
    uVignette: { value: LOOK.grade.vignette },
    // Mask view: soft blur and darkening outside the clear oval (0 inside it).
    uMask: { value: 0 },
    uClear: { value: new THREE.Vector2(LOOK.mask.clear.rx, LOOK.mask.clear.ry) },
    uEdge: { value: new THREE.Vector2(LOOK.mask.edgeBlur, LOOK.mask.edgeDarken) },
    uTexel: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  // Linear light, before OutputPass applies tone mapping and sRGB.
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec3 uWhites; uniform float uContrast, uSaturation, uVignette, uMask;
    uniform vec2 uClear, uEdge, uTexel; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (uMask > 0.5) {
        float k = smoothstep(1.0, 1.6, length((vUv - 0.5) / uClear));
        if (k > 0.0) {
          vec2 r = k * uEdge.x * uTexel;
          vec3 s = c;
          // Two rings of 8 taps (half and full radius), the inner one turned half a step.
          for (int i = 0; i < 8; i++) {
            float a = float(i) * 0.7853982;
            s += texture2D(tDiffuse, vUv + r * vec2(cos(a), sin(a))).rgb;
            s += texture2D(tDiffuse, vUv + 0.5 * r * vec2(cos(a + 0.3926991), sin(a + 0.3926991))).rgb;
          }
          c = (s / 17.0) * (1.0 - k * uEdge.y);
        }
      }
      // Selective HDR emissive bloom (only pixels > 1.05 linear luminance — LED pods, jumbotron, goal lamp — never white ice).
      vec3 bloom = vec3(0.0);
      vec2 br = uTexel * 4.5;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7853982;
        vec3 s1 = texture2D(tDiffuse, vUv + br * vec2(cos(a), sin(a))).rgb;
        bloom += max(s1 - vec3(1.05), vec3(0.0));
      }
      c += (bloom / 8.0) * 0.28;
      c *= uWhites;
      c = max((c - 0.18) * uContrast + 0.18, 0.0);
      c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSaturation);
      vec2 d = vUv - 0.5;
      c *= 1.0 - uVignette * smoothstep(0.25, 0.75, dot(d, d) * 2.0);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/** Takes over rendering: MSAA half-float target, colour grade, then OutputPass (the one tone-mapping step). */
export function Finish({ grade = LOOK.grade }: { grade?: ArenaPreset['grade'] }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);

  const composer = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0 });
    const c = new EffectComposer(gl, target);
    c.renderTarget2.samples = LOOK.msaa; // RenderPass draws the scene into readBuffer = renderTarget2, so that target gets MSAA; the grade output target needs none
    c.addPass(new RenderPass(scene, camera));
    const gp = new ShaderPass(GradeShader);
    gp.uniforms.uWhites.value.set(...grade.whites);
    gp.uniforms.uContrast.value = grade.contrast;
    gp.uniforms.uSaturation.value = grade.saturation;
    gp.uniforms.uVignette.value = grade.vignette;
    c.addPass(gp);
    c.addPass(new OutputPass());
    return { c, gp };
  }, [gl, scene, camera, grade]);

  useEffect(() => () => { composer.c.passes.forEach((p) => p.dispose()); composer.c.dispose(); }, [composer]);

  // The composer's buffers track the drawing buffer: CSS size times pixel ratio.
  useEffect(() => {
    composer.c.setPixelRatio(dpr);
    composer.c.setSize(size.width, size.height);
    composer.gp.uniforms.uTexel.value.set(1 / (size.width * dpr), 1 / (size.height * dpr));
  }, [composer, size, dpr]);

  useFrame(() => {
    if (gl.xr.isPresenting) {
      gl.render(scene, camera);
      return;
    }
    composer.gp.uniforms.uMask.value = maskShown(useStore.getState()) ? 1 : 0;
    composer.c.render();
  }, 1);
  return null;
}
