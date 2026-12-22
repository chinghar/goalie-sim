import type * as THREE from 'three';
import { nextShot } from './actions';
import { session } from './session';
import { useStore } from './store';

// WebXR VR session lifecycle (lazy chunk): zero external dependencies, uses Three.js's built-in gl.xr.

interface XrSessionLike extends EventTarget {
  end: () => Promise<void>;
}
interface XrSystemLike {
  isSessionSupported: (mode: string) => Promise<boolean>;
  requestSession: (mode: string, init?: { optionalFeatures?: string[] }) => Promise<XrSessionLike>;
}

let activeSession: XrSessionLike | null = null;
let starting = false;
let detachControllers: (() => void) | null = null;

function bindControllers(gl: THREE.WebGLRenderer): void {
  detachControllers?.();
  const c0 = gl.xr.getController(0);
  const c1 = gl.xr.getController(1);
  const bind = (c: THREE.XRTargetRaySpace) => {
    c.userData.handedness = null;
    const onConn = (e: { data?: { handedness?: string } }) => {
      c.userData.handedness = e.data?.handedness === 'left' ? 'left' : e.data?.handedness === 'right' ? 'right' : null;
    };
    const onDisc = () => { c.userData.handedness = null; };
    c.addEventListener('connected', onConn);
    c.addEventListener('disconnected', onDisc);
    return () => {
      c.removeEventListener('connected', onConn);
      c.removeEventListener('disconnected', onDisc);
      c.userData.handedness = null;
    };
  };
  const u0 = bind(c0);
  const u1 = bind(c1);
  detachControllers = () => { u0(); u1(); detachControllers = null; };
}

function clearVrState(): void {
  activeSession = null;
  starting = false;
  detachControllers?.();
  session.vrKeys = 0;
  session.vrAim.active = false;
  session.vrAim.lat = 0;
  session.vrAim.h = 0;
  if (session.gl) session.gl.xr.enabled = false;
  useStore.getState().set({ vrActive: false });
}

export async function enterVr(): Promise<void> {
  if (starting || activeSession) return;
  const st = useStore.getState();
  const xr = (navigator as unknown as { xr?: XrSystemLike }).xr;
  if (!xr) {
    st.set({ vrError: 'WebXR is not available in this browser.' });
    return;
  }
  starting = true;
  st.set({ vrError: null });
  let xrSession: XrSessionLike;
  try {
    xrSession = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });
  } catch {
    starting = false;
    useStore.getState().set({ vrError: 'Could not start the VR session.' });
    return;
  }
  const onEnd = () => {
    xrSession.removeEventListener('end', onEnd);
    clearVrState();
  };
  xrSession.addEventListener('end', onEnd);

  const gl = session.gl;
  if (!gl) {
    void xrSession.end().catch(() => {});
    clearVrState();
    useStore.getState().set({ vrError: '3D view is not ready yet. Try again.' });
    return;
  }

  // Register controller slots BEFORE setSession so WebXRManager binds initial inputsourceschange events.
  bindControllers(gl);
  gl.xr.enabled = true;
  try {
    gl.xr.setReferenceSpaceType('local-floor');
    await gl.xr.setSession(xrSession as unknown as XRSession);
  } catch {
    try {
      gl.xr.setReferenceSpaceType('local');
      await gl.xr.setSession(xrSession as unknown as XRSession);
    } catch {
      void xrSession.end().catch(() => {});
      clearVrState();
      useStore.getState().set({ vrError: 'Could not attach VR to the 3D view.' });
      return;
    }
  }
  activeSession = xrSession;
  starting = false;
  useStore.getState().set({ vrActive: true, vrError: null });
  if (useStore.getState().screen === 'menu') nextShot(true);
}

export async function exitVr(): Promise<void> {
  const s = activeSession;
  if (!s) { clearVrState(); return; }
  try { await s.end(); } catch { clearVrState(); }
}
