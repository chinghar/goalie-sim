import { useEffect, useRef } from 'react';
import { RINK } from '../sim/config';
import type { LooseRole } from '../sim/loosePuck';
import { getObservedPatternCounts, OFFENSIVE_PATTERNS } from '../sim/offensivePatterns';
import { getReboundPassStats } from '../sim/reboundPass';
import { session } from '../ui/session';

const ROLE_TAG: Record<LooseRole, string> = {
  primaryPursuer: 'P1',
  secondaryPursuer: 'P2',
  support: 'SUP',
  netFront: 'NET',
  slotCoverage: 'SLOT',
  highCoverage: 'HI',
  weakSide: 'WK',
  backcheck: 'BCK',
};

/**
 * Optional tactical AI debug overlay (?debugAI=1, disabled in normal gameplay).
 * Shows each skater's loose-puck role, movement target, active pursuers, and predicted puck intercept.
 */
export function AiDebugHud() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const c = ref.current;
      const ctx = c?.getContext('2d');
      const sim = session.sim;
      if (c && ctx) {
        const W = c.width, H = c.height;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(7, 13, 22, 0.88)';
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.strokeRect(0.5, 0.5, W - 1, H - 1);

        // Map offensive zone x in [25..100] -> canvas y [H-10..10], y in [-42.5..42.5] -> canvas x [10..W-10]
        const toX = (sy: number) => W * 0.5 + (sy / RINK.halfWidth) * (W * 0.45);
        const toY = (sx: number) => H - 12 - ((sx - 25) / 75) * (H - 28);

        // Goal line & crease
        const gy = toY(RINK.goalLineX);
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.6)';
        ctx.beginPath(); ctx.moveTo(8, gy); ctx.lineTo(W - 8, gy); ctx.stroke();

        const lp = sim?.loosePuck;
        const cp = sim?.shot.play;
        const pos = sim?.playPos;

        if (sim && cp && pos) {
          // Board-aware predicted puck trajectory (cyan dotted path + amber board-hit/intercept marker)
          if (lp && lp.pred.count > 1) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            ctx.moveTo(toX(sim.puck.y), toY(sim.puck.x));
            for (let k = 0; k < lp.pred.count; k += 2) {
              ctx.lineTo(toX(lp.pred.ptsY[k]!), toY(lp.pred.ptsX[k]!));
            }
            ctx.stroke();
            ctx.setLineDash([]);
            if (lp.pred.boardHit) {
              ctx.fillStyle = '#fb923c';
              ctx.fillRect(toX(lp.pred.boardHitY) - 2.5, toY(lp.pred.boardHitX) - 2.5, 5, 5);
            }
          }
          // Predicted interception point
          if (lp && lp.primaryAtt >= 0) {
            const ix = toX(lp.interceptY), iy = toY(lp.interceptX);
            ctx.strokeStyle = '#fbbf24';
            ctx.beginPath();
            ctx.arc(ix, iy, 6, 0, Math.PI * 2);
            ctx.stroke();
          }

          for (let i = 0; i < cp.n; i++) {
            const sx = pos[i * 4]!, sy = pos[i * 4 + 1]!;
            const px = toX(sy), py = toY(sx);
            const isDef = cp.teams[i] === 'def';
            const role = lp?.roles[i];
            const isPursuer = role === 'primaryPursuer' || role === 'secondaryPursuer';

            if (lp && lp.primaryAtt >= 0) {
              const tx = toX(lp.targetY[i]!), ty = toY(lp.targetX[i]!);
              ctx.strokeStyle = isPursuer ? 'rgba(250, 204, 21, 0.8)' : isDef ? 'rgba(148, 163, 184, 0.35)' : 'rgba(248, 113, 113, 0.35)';
              ctx.setLineDash(isPursuer ? [] : [3, 3]);
              ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tx, ty); ctx.stroke();
              ctx.setLineDash([]);
            }

            ctx.fillStyle = isDef ? '#e2e8f0' : '#ef4444';
            ctx.beginPath(); ctx.arc(px, py, isPursuer ? 5.5 : 4, 0, Math.PI * 2); ctx.fill();
            if (isPursuer) {
              ctx.strokeStyle = '#facc15';
              ctx.lineWidth = 1.5;
              ctx.stroke();
              ctx.lineWidth = 1;
            }
            ctx.fillStyle = '#f8fafc';
            ctx.font = '600 9px monospace';
            const tag = role && lp.primaryAtt >= 0
              ? (isPursuer ? `${ROLE_TAG[role]} ${lp.eta[i]!.toFixed(1)}s` : ROLE_TAG[role])
              : cp.ids[i]!;
            ctx.fillText(tag, px + 6, py + 3);
          }

          // Puck
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.arc(toX(sim.puck.y), toY(sim.puck.x), 3.5, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 9.5px monospace';
        const patInfo = cp?.initialPattern
          ? (cp.finalPattern && cp.finalPattern !== cp.initialPattern
            ? `${cp.initialPattern} -> ${cp.finalPattern} (tr:${cp.patternTransitions ?? 0})`
            : cp.initialPattern)
          : (cp?.scenario ?? 'idle');
        const label = lp && lp.primaryAtt >= 0
          ? `${lp.postShotState} · ${lp.controlState} (sw:${lp.roleSwitches})`
          : `PAT: ${patInfo}`;
        ctx.fillText(label, 8, 13);
        if (cp?.lastDecision) {
          ctx.fillStyle = '#cbd5e1';
          ctx.font = '500 8.5px monospace';
          ctx.fillText(cp.lastDecision.slice(0, 38), 8, 25);
        }
        const obs = getObservedPatternCounts();
        const totalObs = OFFENSIVE_PATTERNS.reduce((s, k) => s + obs[k], 0);
        const rps = getReboundPassStats();
        if (rps.attempts > 0) {
          const pct = (v: number) => `${Math.round((v / rps.attempts) * 100)}%`;
          ctx.fillStyle = '#38bdf8';
          ctx.font = '500 8px monospace';
          ctx.fillText(`RP(${rps.attempts}): cln:${pct(rps.clean)} bob:${pct(rps.imperfect)} def:${pct(rps.deflected)} slp:${pct(rps.slipped)} fl:${pct(rps.failedControl)}`, 8, H - 15);
        }
        if (totalObs > 0) {
          ctx.fillStyle = '#64748b';
          ctx.font = '500 8px monospace';
          ctx.fillText(`n=${totalObs} cyc:${obs.boardCycle} hi:${obs.lowToHigh} rsh:${obs.rushTransition} hw:${obs.halfWallSlot} bn:${obs.behindNet}`, 8, H - 5);
        }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={ref}
      width={240}
      height={210}
      style={{ position: 'fixed', left: 12, bottom: 52, zIndex: 40, borderRadius: 8, pointerEvents: 'none' }}
    />
  );
}
