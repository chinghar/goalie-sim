import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { session } from '../ui/session';

/** Hands the 3D view's canvas and renderer to clip export and WebXR VR. Draws nothing. */
export function ClipTap() {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    session.glCanvas = gl.domElement;
    session.gl = gl;
    return () => {
      if (session.glCanvas === gl.domElement) session.glCanvas = null;
      if (session.gl === gl) session.gl = null;
    };
  }, [gl]);
  return null;
}
