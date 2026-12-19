import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { LOOK, type ArenaPreset } from '../look';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uWhites: { value: new THREE.Vector3(...LOOK.grade.whites) },
    uContrast: { value: LOOK.grade.contrast },
    uSaturation: { value: LOOK.grade.saturation },
    uVignette: { value: LOOK.grade.vignette },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  // Linear light, before OutputPass applies tone mapping and sRGB.
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec3 uWhites; uniform float uContrast, uSaturation, uVignette; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb * uWhites;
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
    return c;
  }, [gl, scene, camera, grade]);

  useEffect(() => () => { composer.passes.forEach((p) => p.dispose()); composer.dispose(); }, [composer]);

  // The composer's buffers track the drawing buffer: CSS size times pixel ratio.
  useEffect(() => { composer.setPixelRatio(dpr); composer.setSize(size.width, size.height); }, [composer, size, dpr]);

  useFrame(() => composer.render(), 1);
  return null;
}
