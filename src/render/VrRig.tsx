import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { S_GOALIE } from '../sim/snapshot';
import { nextShot, replay } from '../ui/actions';
import { session } from '../ui/session';
import { M_TO_FT, vrAimFromHands, vrControlsFromPads, type HandPose, type XrPadLike } from '../ui/vrMath';
import { toThree } from './coords';

// Lazy WebXR rig: mounted only while a VR session is active. Parents the XR camera into a crease rig
// scaled 1 m -> 3.28084 ft (1:1 real-world scale), tracks left/right controllers, and feeds the sim.

interface XrInputSourceLike {
  handedness?: string;
  gamepad?: XrPadLike;
}
interface XrSessionWithInputs {
  inputSources?: Iterable<XrInputSourceLike>;
}

export function VrRig() {
  const { gl, scene, camera } = useThree();
  const rig = useMemo(() => {
    const g = new THREE.Group();
    g.scale.setScalar(M_TO_FT);
    return g;
  }, []);
  const leftMark = useRef<THREE.Mesh>(null);
  const rightMark = useRef<THREE.Mesh>(null);
  const leftPose = useMemo<HandPose>(() => ({ x: 0, y: 0, z: 0 }), []);
  const rightPose = useMemo<HandPose>(() => ({ x: 0, y: 0, z: 0 }), []);
  const padsBuf = useMemo<(XrPadLike | null)[]>(() => [null, null], []);
  const ctrlOut = useMemo(() => ({ keys: 0, next: false, replay: false }), []);
  const prevBtns = useRef({ next: false, replay: false });
  const c0Hand = useRef<'left' | 'right' | null>(null);
  const c1Hand = useRef<'left' | 'right' | null>(null);

  useEffect(() => {
    const c0 = gl.xr.getController(0);
    const c1 = gl.xr.getController(1);
    const onC0 = (e: { data?: { handedness?: string } }) => {
      c0Hand.current = e.data?.handedness === 'left' ? 'left' : e.data?.handedness === 'right' ? 'right' : null;
    };
    const onC1 = (e: { data?: { handedness?: string } }) => {
      c1Hand.current = e.data?.handedness === 'left' ? 'left' : e.data?.handedness === 'right' ? 'right' : null;
    };
    const clearC0 = () => { c0Hand.current = null; };
    const clearC1 = () => { c1Hand.current = null; };
    c0.addEventListener('connected', onC0 as unknown as THREE.EventListener<object, 'connected', THREE.Object3D>);
    c1.addEventListener('connected', onC1 as unknown as THREE.EventListener<object, 'connected', THREE.Object3D>);
    c0.addEventListener('disconnected', clearC0);
    c1.addEventListener('disconnected', clearC1);

    scene.add(rig);
    rig.add(camera);
    rig.add(c0);
    rig.add(c1);
    return () => {
      c0.removeEventListener('connected', onC0 as unknown as THREE.EventListener<object, 'connected', THREE.Object3D>);
      c1.removeEventListener('connected', onC1 as unknown as THREE.EventListener<object, 'connected', THREE.Object3D>);
      c0.removeEventListener('disconnected', clearC0);
      c1.removeEventListener('disconnected', clearC1);
      scene.add(camera);
      rig.remove(c0);
      rig.remove(c1);
      scene.remove(rig);
    };
  }, [gl, scene, camera, rig]);

  useFrame(() => {
    const v = session.view;
    // Place the XR rig on the ice at the goalie's crease position, facing down-ice.
    toThree(v[S_GOALIE], v[S_GOALIE + 1], 0, rig.position);
    rig.rotation.set(0, Math.PI + v[S_GOALIE + 2] - Math.PI / 2, 0);

    const c0 = gl.xr.getController(0);
    const c1 = gl.xr.getController(1);
    let hasL = false, hasR = false;
    if (c0Hand.current === 'left' || (c0Hand.current === null && c0.visible)) {
      leftPose.x = c0.position.x; leftPose.y = c0.position.y; leftPose.z = c0.position.z; hasL = true;
    } else if (c0Hand.current === 'right') {
      rightPose.x = c0.position.x; rightPose.y = c0.position.y; rightPose.z = c0.position.z; hasR = true;
    }
    if (c1Hand.current === 'right' || (c1Hand.current === null && c1.visible && !hasR)) {
      rightPose.x = c1.position.x; rightPose.y = c1.position.y; rightPose.z = c1.position.z; hasR = true;
    } else if (c1Hand.current === 'left') {
      leftPose.x = c1.position.x; leftPose.y = c1.position.y; leftPose.z = c1.position.z; hasL = true;
    }

    if (leftMark.current) {
      leftMark.current.visible = hasL;
      if (hasL) leftMark.current.position.set(leftPose.x, leftPose.y, leftPose.z);
    }
    if (rightMark.current) {
      rightMark.current.visible = hasR;
      if (hasR) rightMark.current.position.set(rightPose.x, rightPose.y, rightPose.z);
    }

    vrAimFromHands(hasL ? leftPose : null, hasR ? rightPose : null, session.vrAim);

    const xrSession = gl.xr.getSession() as unknown as XrSessionWithInputs | null;
    padsBuf[0] = null;
    padsBuf[1] = null;
    if (xrSession?.inputSources) {
      let i = 0;
      for (const src of xrSession.inputSources) {
        if (i < 2 && src.gamepad) padsBuf[i++] = src.gamepad;
      }
    }
    vrControlsFromPads(padsBuf, ctrlOut);
    session.vrKeys = ctrlOut.keys;
    if (ctrlOut.next && !prevBtns.current.next) nextShot();
    if (ctrlOut.replay && !prevBtns.current.replay) replay();
    prevBtns.current.next = ctrlOut.next;
    prevBtns.current.replay = ctrlOut.replay;
  });

  return (
    <primitive object={rig}>
      <mesh ref={leftMark} visible={false}>
        <sphereGeometry args={[0.045, 12, 12]} />
        <meshBasicMaterial color="#6fe0a0" transparent opacity={0.55} />
      </mesh>
      <mesh ref={rightMark} visible={false}>
        <sphereGeometry args={[0.045, 12, 12]} />
        <meshBasicMaterial color="#3a9bf0" transparent opacity={0.55} />
      </mesh>
    </primitive>
  );
}
