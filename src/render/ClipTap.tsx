import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { session } from '../ui/session';

/** Hands the 3D view's canvas to clip export (src/ui/clipRecorder.ts). Draws nothing. */
export function ClipTap() {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    session.glCanvas = gl.domElement;
    return () => { if (session.glCanvas === gl.domElement) session.glCanvas = null; };
  }, [gl]);
  return null;
}
