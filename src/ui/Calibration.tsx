import { useCallback, useEffect, useRef, useState } from 'react';
import { toMenu } from './actions';
import css from './app.module.css';
import { useStore } from './store';
import { useTouchActive } from './TouchControls';

const BEAT_MS = 600;
const BEATS = 12;
const WARMUP = 2;

/**
 * Input-lag calibration: tap in time with a flashing circle. Tapping in rhythm cancels
 * reaction time, so the average tap-minus-beat offset is display plus input latency.
 */
export function Calibration() {
  const setSettings = useStore((s) => s.setSettings);
  const touch = useTouchActive();
  const [running, setRunning] = useState(false);
  const [flash, setFlash] = useState(false);
  const [result, setResult] = useState<number | null>(null);
  const start = useRef(0);
  const taps = useRef<number[]>([]);

  const begin = useCallback(() => {
    taps.current = [];
    setResult(null);
    setRunning(true);
    start.current = performance.now() + 800;
  }, []);

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const tick = () => {
      const t = performance.now() - start.current;
      const k = Math.floor(t / BEAT_MS);
      setFlash(t >= 0 && t - k * BEAT_MS < 90 && k < BEATS);
      if (t > BEATS * BEAT_MS + 300) {
        setRunning(false);
        const offs = taps.current
          .map((tap) => tap - start.current)
          .filter((x) => x > (WARMUP - 0.5) * BEAT_MS)
          .map((x) => x - Math.round(x / BEAT_MS) * BEAT_MS)
          .sort((a, b) => a - b);
        setResult(offs.length >= 4 ? Math.max(0, Math.min(250, Math.round(offs[Math.floor(offs.length / 2)]))) : -1);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const tap = (e: Event) => {
      if (e instanceof KeyboardEvent && e.code !== 'Space') return;
      e.preventDefault();
      taps.current.push(performance.now());
    };
    window.addEventListener('keydown', tap);
    window.addEventListener('pointerdown', tap);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', tap);
      window.removeEventListener('pointerdown', tap);
    };
  }, [running]);

  return (
    <div className={css.calib} data-testid="calibration">
      <h2>Input-lag calibration</h2>
      <p className={css.sub}>{touch ? 'Tap the screen' : 'Press Space (or click)'} in rhythm with the flash, {BEATS} beats. Try to land exactly on it.</p>
      <div className={flash ? css.pulseOn : css.pulse} />
      {!running && result === null && <button type="button" className={css.primary} style={{ width: 240 }} onClick={begin}>Start</button>}
      {!running && result !== null && (
        <>
          <p>{result < 0 ? 'Not enough taps. Try again.' : `Measured offset: ${result} ms`}</p>
          <div className={css.btns} style={{ width: 'min(360px, 100%)' }}>
            {result >= 0 && (
              <button type="button" className={css.primary} onClick={() => { setSettings({ lagMs: result }); toMenu(); }}>
                Save
              </button>
            )}
            <button type="button" className={css.secondary} onClick={begin}>Again</button>
          </div>
        </>
      )}
      <button type="button" className={css.calibBack} onClick={toMenu}>Back</button>
    </div>
  );
}
