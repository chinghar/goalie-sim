import { useStore } from '../ui/store';
import type { RawShape } from './gear';
import { gearColors, LOOK } from './look';

/**
 * Sculpts players and gear on background threads while the page loads, so the menu stays responsive at every quality.
 * Shapes that do not arrive are sculpted on the main thread when first needed, with the same result.
 */
function sculptAhead(): Promise<unknown> {
  const { quality, gear } = useStore.getState().settings;
  if (typeof Worker === 'undefined') return Promise.resolve();
  const near = gearColors(gear), far = { ...near, stripes: true, padStyle: undefined, maskStyle: undefined };
  const store = import('./gear');
  let job = 0;
  const run = () => new Promise<void>((done) => {
    const w = new Worker(new URL('./sculptWorker.ts', import.meta.url), { type: 'module' });
    const next = () => w.postMessage({ job: job++, near, far, low: quality === 'low' });
    const stop = () => { w.terminate(); done(); };
    w.onerror = stop;
    setTimeout(stop, LOOK.maxWait.sculpt * 1000);
    w.onmessage = ({ data }: MessageEvent<{ shapes: RawShape[]; more: boolean }>) => {
      if (data.more) next();
      void store.then((m) => { data.shapes.forEach(m.addShape); if (!data.more) stop(); }).catch(stop);
    };
    next();
  });
  return Promise.all(Array.from({ length: Math.max(1, Math.min(LOOK.sculptThreads, (navigator.hardwareConcurrency || 2) - 1)) }, run)).catch(() => {});
}

/** Settles once the shapes are ready, or at once if they cannot be made ahead. */
export const sculpting = sculptAhead();
