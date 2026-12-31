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
  const { gl, camera } = useThree();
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

  useEffect(() => {
    const c0 = gl.xr.getController(0);
    const c1 = gl.xr.getController(1);
    const prevParent = camera.parent;
    rig.add(camera);
    rig.add(c0);
    rig.add(c1);
    return () => {
      rig.remove(camera);
      if (prevParent) prevParent.add(camera);
      camera.scale.set(1, 1, 1);
      camera.updateProjectionMatrix();
      rig.remove(c0);
      rig.remove(c1);
    };
  }, [gl, camera, rig]);

  useFrame(() => {
    const v = session.view;
    // Place the XR rig on the ice at the goalie's crease position, facing down-ice.
    if (!session.gone) { // the goalie leaves for the bench alone
      toThree(v[S_GOALIE], v[S_GOALIE + 1], 0, rig.position);
      rig.rotation.set(0, Math.PI + v[S_GOALIE + 2] - Math.PI / 2, 0);
    }

    const c0 = gl.xr.getController(0);
    const c1 = gl.xr.getController(1);
    const h0 = c0.userData.handedness as 'left' | 'right' | null | undefined;
    const h1 = c1.userData.handedness as 'left' | 'right' | null | undefined;
    let hasL = false, hasR = false;
    if (c0.visible) {
      if (h0 === 'right') {
        rightPose.x = c0.position.x; rightPose.y = c0.position.y; rightPose.z = c0.position.z; hasR = true;
      } else {
        leftPose.x = c0.position.x; leftPose.y = c0.position.y; leftPose.z = c0.position.z; hasL = true;
      }
    }
    if (c1.visible) {
      if (h1 === 'left') {
        leftPose.x = c1.position.x; leftPose.y = c1.position.y; leftPose.z = c1.position.z; hasL = true;
      } else if (h1 === 'right' || !hasR) {
        rightPose.x = c1.position.x; rightPose.y = c1.position.y; rightPose.z = c1.position.z; hasR = true;
      }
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
