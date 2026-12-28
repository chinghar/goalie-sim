import { useEffect, useRef } from 'react';
import { playEvent } from '../audio/sfx';
import { NET, RINK } from '../sim/config';
import { S_GOALIE, S_PUCK, S_SHOOTER } from '../sim/snapshot';
import css from './app.module.css';
import { computeRadar, RADAR, type RadarOut } from './creaseRadarMath';
import { session } from './session';
import { PHONE, useMedia } from './screen';
import { useStore } from './store';

// Compact top-right crease radar + subtle peripheral post-edge cues.
// Updates SVG attributes directly in rAF (zero React re-renders per frame, zero useFrame allocations).

const NET_LEFT = RADAR.cx - NET.halfWidth * RADAR.scale;
const NET_W = NET.halfWidth * 2 * RADAR.scale;
const NET_DEPTH = 10;
const CREASE_R = RADAR.creaseRadiusFt * RADAR.scale;
const POST_TAP_COOLDOWN_MS = 400;

export function CreaseRadar() {
  const enabled = useStore((s) => s.settings.creaseRadar);
  const tutorial = useStore((s) => s.tutorialStep !== null);
  const replayActive = useStore((s) => s.replayActive);
  const blackout = useStore((s) => s.blackout);
  const gameCard = useStore((s) => s.game?.card);
  const challengeCard = useStore((s) => s.challenge?.card);
  const embedError = useStore((s) => s.embed?.error);
  const result = useStore((s) => s.result);
  const watching = useStore((s) => s.ot?.cam === 'broadcast');
  const covered = useMedia(PHONE) && tutorial; // by the tutorial's card

  const angleRef = useRef<SVGLineElement>(null);
  const coneRef = useRef<SVGPolygonElement>(null);
  const goalieRef = useRef<SVGCircleElement>(null);
  const puckRef = useRef<SVGCircleElement>(null);
  const leftTickRef = useRef<HTMLDivElement>(null);
  const rightTickRef = useRef<HTMLDivElement>(null);

  const visible = enabled && !covered && !replayActive && !blackout && !gameCard && !challengeCard && !embedError && !watching;

  useEffect(() => {
    if (!visible) return;
    const out: RadarOut = { gx: 0, gy: 0, px: 0, py: 0, coneX1: 0, coneY1: 0, coneX2: 0, coneY2: 0, postEdge: 0, postTight: false };
    let prevPost: -1 | 0 | 1 = 0;
    let lastTap = 0;
    let raf = 0;

    const tick = () => {
      const v = session.view;
      const gx = v[S_GOALIE]!;
      const gy = v[S_GOALIE + 1]!;
      const alpha = v[S_GOALIE + 2]!;
      // Use puck position when live; fall back to shooter carry if puck is behind goal line.
      const px = v[S_PUCK]! < RINK.goalLineX ? v[S_PUCK]! : v[S_SHOOTER]!;
      const py = v[S_PUCK]! < RINK.goalLineX ? v[S_PUCK + 1]! : v[S_SHOOTER + 1]!;
      computeRadar(gx, gy, alpha, px, py, out);

      if (angleRef.current) {
        angleRef.current.setAttribute('x2', out.px.toFixed(1));
        angleRef.current.setAttribute('y2', out.py.toFixed(1));
      }
      if (coneRef.current) {
        coneRef.current.setAttribute('points', `${out.gx.toFixed(1)},${out.gy.toFixed(1)} ${out.coneX1.toFixed(1)},${out.coneY1.toFixed(1)} ${out.coneX2.toFixed(1)},${out.coneY2.toFixed(1)}`);
      }
      if (goalieRef.current) {
        goalieRef.current.setAttribute('cx', out.gx.toFixed(1));
        goalieRef.current.setAttribute('cy', out.gy.toFixed(1));
      }
      if (puckRef.current) {
        puckRef.current.setAttribute('cx', out.px.toFixed(1));
        puckRef.current.setAttribute('cy', out.py.toFixed(1));
      }
      if (leftTickRef.current) {
        leftTickRef.current.style.opacity = out.postEdge === -1 ? (out.postTight ? '0.85' : '0.45') : '0';
      }
      if (rightTickRef.current) {
        rightTickRef.current.style.opacity = out.postEdge === 1 ? (out.postTight ? '0.85' : '0.45') : '0';
      }

      if (out.postEdge !== 0 && out.postEdge !== prevPost && out.postTight && session.mode === 'live' && !session.paused) {
        const now = performance.now();
        if (now - lastTap >= POST_TAP_COOLDOWN_MS) {
          lastTap = now;
          playEvent('post', 0.14, { pan: out.postEdge * 0.65, gain: 0.35, behind: true });
        }
      }
      prevPost = out.postEdge;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [visible]);

  if (!visible) return null;

  return (
    <>
      <div
        className={`${css.radar} ${result ? css.radarResult : ''}`}
        data-testid="crease-radar"
        aria-hidden="true"
      >
        <svg viewBox={`0 0 ${RADAR.w} ${RADAR.h}`} width={RADAR.w} height={RADAR.h}>
          {/* Crease semicircle (6 ft radius) */}
          <path
            d={`M ${RADAR.cx - CREASE_R} ${RADAR.goalY} A ${CREASE_R} ${CREASE_R} 0 0 1 ${RADAR.cx + CREASE_R} ${RADAR.goalY} Z`}
            fill="rgba(46, 140, 230, 0.22)"
            stroke="rgba(124, 196, 255, 0.55)"
            strokeWidth="1"
          />
          {/* Goal line */}
          <line x1={4} y1={RADAR.goalY} x2={RADAR.w - 4} y2={RADAR.goalY} stroke="rgba(255, 107, 107, 0.45)" strokeWidth="1" />
          {/* Net frame behind goal line */}
          <rect x={NET_LEFT} y={RADAR.goalY} width={NET_W} height={NET_DEPTH} rx={2} fill="rgba(255, 255, 255, 0.06)" stroke="#ff6b6b" strokeWidth="1.4" />
          {/* Posts */}
          <circle cx={NET_LEFT} cy={RADAR.goalY} r={2} fill="#ff6b6b" />
          <circle cx={NET_LEFT + NET_W} cy={RADAR.goalY} r={2} fill="#ff6b6b" />
          {/* Center-of-net to puck/shooter angle line */}
          <line ref={angleRef} x1={RADAR.cx} y1={RADAR.goalY} x2={RADAR.cx} y2={RADAR.pad} stroke="rgba(238, 244, 250, 0.24)" strokeWidth="1" strokeDasharray="2 2" />
          {/* Goalie facing wedge */}
          <polygon ref={coneRef} points={`${RADAR.cx},${RADAR.goalY - 8} ${RADAR.cx - 5},${RADAR.goalY - 20} ${RADAR.cx + 5},${RADAR.goalY - 20}`} fill="rgba(124, 196, 255, 0.28)" />
          {/* Puck / shooter bearing */}
          <circle ref={puckRef} cx={RADAR.cx} cy={RADAR.pad} r={2.6} fill="#f5c542" />
          {/* Goalie position */}
          <circle ref={goalieRef} cx={RADAR.cx} cy={RADAR.goalY - 8} r={3.2} fill="#eef4fa" stroke="#0c131e" strokeWidth="1" />
        </svg>
      </div>
      <div ref={leftTickRef} className={css.postTickL} aria-hidden="true" />
      <div ref={rightTickRef} className={css.postTickR} aria-hidden="true" />
    </>
  );
}
