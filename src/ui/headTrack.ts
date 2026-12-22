import { createHeadFilter, findFaceCenter, type FacePoint } from './headTrackMath';
import { session } from './session';
import { useStore } from './store';

// Experimental webcam head tracking (lazy chunk): runs 100% locally in memory and stops all tracks when turned off.

interface DetectedFace { boundingBox: { x: number; y: number; width: number; height: number } }
interface NativeFaceDetector { detect: (src: CanvasImageSource) => Promise<DetectedFace[]> }
type FaceDetectorCtor = new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => NativeFaceDetector;

const W = 64, H = 48, INTERVAL_MS = 66;
const filter = createHeadFilter();

let token = 0;
let stream: MediaStream | null = null;
let video: HTMLVideoElement | null = null;
let timer: number | null = null;
let busy = false;
let detector: NativeFaceDetector | null = null;
let onTrackEnded: (() => void) | null = null;

function clearHead(): void {
  session.head.active = false;
  session.head.leanY = 0;
  session.head.leanZ = 0;
  session.head.yaw = 0;
  session.head.pitch = 0;
}

function cleanup(): void {
  if (timer !== null) { clearInterval(timer); timer = null; }
  if (stream) {
    for (const t of stream.getTracks()) {
      if (onTrackEnded) t.removeEventListener('ended', onTrackEnded);
      t.stop();
    }
    stream = null;
  }
  onTrackEnded = null;
  if (video) { video.srcObject = null; video = null; }
  busy = false;
  detector = null;
  filter.reset();
  clearHead();
  window.removeEventListener('pagehide', stopHeadTrack);
}

function errorMessage(err: unknown): string {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return 'Camera access was denied.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'No webcam was found.';
  return 'Could not start the webcam.';
}

export async function startHeadTrack(): Promise<void> {
  const st = useStore.getState();
  if (st.headTrack !== 'off') return;
  const id = ++token;
  cleanup();
  if (!navigator.mediaDevices?.getUserMedia) {
    st.set({ headTrack: 'off', headTrackError: 'Webcam access is not available in this browser.' });
    return;
  }
  st.set({ headTrack: 'starting', headTrackError: null });
  let s: MediaStream;
  try {
    s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 160 }, height: { ideal: 120 }, facingMode: 'user' }, audio: false });
  } catch (err) {
    if (token === id) useStore.getState().set({ headTrack: 'off', headTrackError: errorMessage(err) });
    return;
  }
  if (token !== id) { for (const t of s.getTracks()) t.stop(); return; }

  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.srcObject = s;
  try { await v.play(); } catch { /* autoplay policies ignore muted playsInline, but continue if frames arrive */ }
  if (token !== id) {
    for (const t of s.getTracks()) t.stop();
    v.srcObject = null;
    return;
  }

  stream = s;
  video = v;
  onTrackEnded = () => {
    if (token !== id) return;
    token++;
    cleanup();
    useStore.getState().set({ headTrack: 'off', headTrackError: 'Webcam disconnected.' });
  };
  for (const t of s.getVideoTracks()) t.addEventListener('ended', onTrackEnded);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const FD = (window as unknown as { FaceDetector?: FaceDetectorCtor }).FaceDetector;
  if (FD) {
    try { detector = new FD({ fastMode: true, maxDetectedFaces: 1 }); } catch { detector = null; }
  }

  session.head.active = true;
  window.addEventListener('pagehide', stopHeadTrack);
  useStore.getState().set({ headTrack: 'on', headTrackError: null });

  const tick = async () => {
    if (busy || token !== id || !video || video.readyState < 2 || !ctx) return;
    busy = true;
    try {
      let pt: FacePoint | null = null;
      if (detector && video.videoWidth > 0 && video.videoHeight > 0) {
        try {
          const faces = await detector.detect(video);
          if (faces.length > 0) {
            const b = faces[0]!.boundingBox;
            pt = { x: (b.x + b.width / 2) / video.videoWidth, y: (b.y + b.height / 2) / video.videoHeight };
          }
        } catch {
          detector = null; // native detector failed: fall back to skin-centroid
        }
      }
      if (!detector) {
        ctx.drawImage(video, 0, 0, W, H);
        pt = findFaceCenter(ctx.getImageData(0, 0, W, H).data, W, H);
      }
      if (token !== id) return;
      const out = filter.update(pt, useStore.getState().settings.headTrackStrength);
      session.head.leanY = out.leanY;
      session.head.leanZ = out.leanZ;
      session.head.yaw = out.yaw;
      session.head.pitch = out.pitch;
    } catch {
      // Ignore transient frame-read errors while the stream settles.
    } finally {
      busy = false;
    }
  };
  timer = window.setInterval(() => { void tick(); }, INTERVAL_MS);
}

export function stopHeadTrack(): void {
  token++;
  cleanup();
  useStore.getState().set({ headTrack: 'off', headTrackError: null });
}

export function recenterHead(): void {
  filter.recenter();
  session.head.leanY = 0;
  session.head.leanZ = 0;
  session.head.yaw = 0;
  session.head.pitch = 0;
}
