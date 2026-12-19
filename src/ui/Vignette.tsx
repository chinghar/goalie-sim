import { useEffect, useRef, type CSSProperties } from 'react';
import { LOOK } from '../render/look';
import { DT } from '../sim/config';
import { S_EYE } from '../sim/snapshot';
import { vignetteLevel } from './comfort';
import { session } from './session';
import { useStore } from './store';

// farthest-corner circle: its radius is the screen half-diagonal, so the clear stop is a fraction of it.
const STYLE: CSSProperties = {
  position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 0,
  background: `radial-gradient(circle farthest-corner at center, transparent ${LOOK.comfort.vignetteClear * 100}%, #000 100%)`,
};

/** Comfort vignette: darkens the screen edges while the goalie's eye moves (first-person camera only). */
export function Vignette() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const st = useStore.getState();
      const camMode = st.replayActive ? st.camera : 'goalie';
      let o = 0;
      if (st.settings.a11y.vignette && camMode === 'goalie' && !session.paused && !session.held && session.mode !== 'idle'
        && session.phase !== 'done') {
        const p = session.prev, c = session.cur;
        const dx = c[S_EYE] - p[S_EYE], dy = c[S_EYE + 1] - p[S_EYE + 1], dz = c[S_EYE + 2] - p[S_EYE + 2];
        o = vignetteLevel(Math.sqrt(dx * dx + dy * dy + dz * dz) / DT) * LOOK.comfort.vignetteMaxOpacity;
      }
      const s = o.toFixed(3);
      if (ref.current && ref.current.style.opacity !== s) ref.current.style.opacity = s;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div ref={ref} style={STYLE} data-testid="vignette" aria-hidden="true" />;
}
