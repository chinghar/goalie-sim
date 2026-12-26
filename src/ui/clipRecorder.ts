import { addAfterEffect } from '@react-three/fiber';
import { CLIP, clipCaption, clipFileName, clipSize, pickMime } from './clip';
import { session } from './session';
import { useStore } from './store';

// Clip export (loaded on first "Save clip"): replay the shot as the player set it, copy each rendered frame into a 2D
// canvas with a caption, and record that canvas. The copy runs after react-three-fiber renders, in the same animation
// frame, so the WebGL buffer still holds the frame without preserveDrawingBuffer.

let active: ((keep: boolean) => void) | null = null;
/** Bumped by each Save clip: a call that waited and finds a newer one gives up (a double click starts one recording). */
let seq = 0;

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Phones only open the share sheet from a tap, so a shareable clip waits for "Share clip" (ResultPanel).
function deliver(file: File): void {
  const set = useStore.getState().set;
  if (navigator.canShare?.({ files: [file] })) set({ clip: 'ready', clipFile: file });
  else {
    download(file);
    set({ clip: 'idle' });
  }
}

/** Download the finished clip instead of sharing it. */
export function downloadClip(): void {
  const { clipFile, set } = useStore.getState();
  if (clipFile) download(clipFile);
  set({ clip: 'idle', clipFile: null });
}

/** Record the replay (restarted from its start) with the current camera, speed and angle lines. */
export async function saveClip(): Promise<void> {
  if (active) return; // the second click of a double click: the first is already recording
  const gen = ++seq;
  const st = useStore.getState();
  const gl = session.glCanvas, result = st.result;
  const mime = pickMime((t) => MediaRecorder.isTypeSupported(t));
  if (!gl || !result || !mime || st.prompt) return;
  // Right after the result the play is still settling and a replay cannot start yet: wait for it (up to 3 s).
  st.set({ clip: 'rec', clipFile: null });
  for (let t = 0; ; t += 100) {
    if (gen !== seq) return;
    const now = useStore.getState();
    if (t >= 3000 || now.result !== result || now.panel === 'pause' || now.screen !== 'play') { now.set({ clip: 'idle' }); return; }
    if (session.startReplay(true)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  useStore.getState().set({ panel: null });

  const { w, h } = clipSize(gl.width, gl.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const big = Math.round(h * 0.045), small = Math.round(big * 0.6), pad = Math.round(big * 0.5);
  const bigFont = `600 ${big}px system-ui, sans-serif`, smallFont = `${small}px system-ui, sans-serif`; // built once, not per frame
  let caption = '', stripW = 0;
  const setCaption = (text: string) => {
    caption = text;
    g.font = bigFont;
    stripW = g.measureText(text).width + pad * 2;
  };
  setCaption(clipCaption(result, null));

  const rec = new MediaRecorder(canvas.captureStream(CLIP.fps), { mimeType: mime, videoBitsPerSecond: CLIP.bitrate });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };

  const stripH = big + small + pad * 3, y0 = h - stripH - pad;
  const removeDraw = addAfterEffect(() => {
    g.drawImage(gl, 0, 0, w, h);
    g.fillStyle = 'rgba(8, 12, 18, 0.62)';
    g.fillRect(pad, y0, stripW, stripH);
    g.fillStyle = '#ffffff';
    g.font = bigFont;
    g.fillText(caption, pad * 2, y0 + pad + big * 0.85);
    g.fillStyle = 'rgba(255, 255, 255, 0.7)';
    g.font = smallFont;
    g.fillText('Goalie Sim', pad * 2, y0 + pad * 2 + big + small * 0.8);
  });

  let tail: ReturnType<typeof setTimeout> | undefined;
  const unsub = useStore.subscribe((s) => {
    if (!s.replayActive || s.panel === 'pause' || s.screen !== 'play') stop(false);
    else if (s.replayResult && tail === undefined) {
      setCaption(clipCaption(result, s.replayResult.outcome));
      tail = setTimeout(() => stop(true), CLIP.tailMs);
    }
  });

  function stop(keep: boolean): void {
    if (active !== stop) return;
    active = null;
    removeDraw();
    unsub();
    clearTimeout(tail);
    rec.onstop = () => {
      const outcome = useStore.getState().replayResult?.outcome ?? result!.outcome;
      if (keep && chunks.length) deliver(new File(chunks, clipFileName(outcome, new Date(), mime!), { type: mime!.split(';')[0] }));
      else useStore.getState().set({ clip: 'idle' });
    };
    rec.stop();
    if (!keep) useStore.getState().set({ clip: 'idle' });
  }
  active = stop;
  rec.start(500);
}
