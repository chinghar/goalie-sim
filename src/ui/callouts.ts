// Teammate callouts: short shouts read from the sim after each tick. UI only; the sim does not know about them.
import type { Sim } from '../sim/sim';

export type Callout = 'Screen!' | 'Pass!' | 'Rebound!';

/** Per-shot memory so a rebound is called once. Reset it with the session. */
export interface CalloutState { rebound: boolean }

/** The callout for the tick the sim just stepped (sim.tick - 1), or null. */
export function calloutAfterStep(sim: Sim, st: CalloutState): Callout | null {
  const t = sim.tick - 1;
  const shot = sim.shot;
  if (t === shot.readyTicks && shot.traffic === 'screen') return 'Screen!';
  if (shot.play) {
    for (const p of shot.play.passes) if (p.tick === t) return 'Pass!';
  } else if (shot.oneTimer && t === shot.releaseTick - shot.passTicks) return 'Pass!';
  // A loose puck after a save, with an attacker coming for it.
  if (!st.rebound && sim.rebounders.length > 0 && sim.firstContact === 'save' && sim.contactPart >= 0 && !sim.caught && !sim.outcome) {
    st.rebound = true;
    return 'Rebound!';
  }
  return null;
}
