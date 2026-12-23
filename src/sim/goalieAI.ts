// Intelligent NHL goalie AI controller for automated possession verification & demo simulation.
// Reads live puck position, velocity, trajectory, screen/deflection occlusion, and wraparounds
// to output realistic, human-imperfect InputState without modifying player-controlled gameplay.
import { AIM_UNITS_PER_FT, NET, RINK, TICK_HZ } from './config';
import { KEY, type InputState } from './input';
import { clamp } from './math';
import type { Sim } from './sim';

export interface GoalieAIState {
  /** Base reaction latency in ticks (~160 ms unobstructed, longer when screened). */
  baseReactionTicks: number;
  /** Extra ticks added when shot is screened or redirected. */
  screenDelayTicks: number;
  /** Tick when the goalie last saw a redirect so reaction lag applies realistically. */
  redirectSeenTick: number;
  /** Perceived aim target (goalie-local lateral ft, height ft). */
  aimLatFt: number;
  aimHFt: number;
}

export function createGoalieAI(skill = 0.72): GoalieAIState {
  const s = clamp(skill, 0.2, 1);
  return {
    baseReactionTicks: Math.round((0.26 - s * 0.12) * TICK_HZ),
    screenDelayTicks: Math.round((0.18 - s * 0.06) * TICK_HZ),
    redirectSeenTick: -1,
    aimLatFt: 0,
    aimHFt: 2.2,
  };
}

/** Compute one tick of realistic NHL goalie positioning, post-seal, tracking, and save response. */
export function stepGoalieAI(sim: Sim, ai: GoalieAIState, out: InputState): InputState {
  const g = sim.goalie;
  const pk = sim.puck;
  const sh = sim.shot;
  const t = sim.tick;
  const gx = RINK.goalLineX;

  let keys = 0;

  // 1. Wraparound / behind-the-net detection: seal the near post!
  const behindNet = pk.x > gx - 1.2 && Math.abs(pk.y) < 16;
  if (behindNet) {
    keys |= pk.y < 0 ? KEY.POST_L : KEY.POST_R;
    out.keys = keys;
    out.aimLat = 0;
    out.aimH = Math.round(1.6 * AIM_UNITS_PER_FT);
    return out;
  }

  // 2. Angle bisector & depth adjustment based on puck distance and threat.
  const dx = Math.max(1.5, gx - pk.x);
  const distToNet = Math.sqrt(dx * dx + pk.y * pk.y);
  // Challenge deeper out on breakaways & slot threats; play tighter on point shots and cross-crease.
  const idealDepth = clamp(
    distToNet < 18 ? 3.2 : distToNet < 30 ? 4.6 : 3.8,
    1.8,
    5.4,
  );
  const frac = idealDepth / dx;
  const targetX = gx - idealDepth;
  const targetY = clamp(pk.y * (1 - frac), -(NET.halfWidth - 0.55), NET.halfWidth - 0.55);

  const dy = targetY - g.y;
  const dDepth = targetX - g.x;

  // Avoid excessive jitter when already square to a low-threat puck.
  const latDead = distToNet > 32 ? 0.35 : 0.16;
  if (dy > latDead) keys |= KEY.RIGHT;
  else if (dy < -latDead) keys |= KEY.LEFT;
  if (Math.abs(dy) > 1.4) keys |= KEY.TPUSH;

  if (dDepth < -0.35) keys |= KEY.OUT;
  else if (dDepth > 0.35) keys |= KEY.IN;

  // 3. Shot flight reaction (with screen & deflection latency).
  if (t >= sh.releaseTick && !sim.caught && !sim.outcome) {
    if (sim.redirected && ai.redirectSeenTick < 0) ai.redirectSeenTick = t;
    const screened = sh.traffic === 'screen';
    const reactionDelay = ai.baseReactionTicks + (screened ? ai.screenDelayTicks : 0);
    const reacted = t >= sh.releaseTick + reactionDelay;
    const redirectReacted = !sim.redirected || (ai.redirectSeenTick >= 0 && t >= ai.redirectSeenTick + Math.round(0.11 * TICK_HZ));

    // Loose puck rebound near the crease: try to cover it!
    const pkSpeed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz);
    const dxG = pk.x - g.x, dyG = pk.y - g.y;
    if (sim.contactPart >= 0 && pkSpeed < 22 && dxG * dxG + dyG * dyG < 16) {
      keys |= KEY.COVER | KEY.BUTTERFLY;
    } else if (reacted && pk.vx > 2 && redirectReacted) {
      // Project puck trajectory to the goalie's current x-plane.
      const dtGoalie = clamp((g.x - pk.x) / pk.vx, 0, 0.7);
      const predY = pk.y + pk.vy * dtGoalie;
      const predZ = Math.max(0.1, pk.z + pk.vz * dtGoalie - 0.5 * sim.cfg.physics.gravity * dtGoalie * dtGoalie);

      // Drop to butterfly on low shots, stay upright/crouched on high shots.
      if (predZ < 1.85) keys |= KEY.BUTTERFLY;

      // Move hands smoothly toward predicted lateral & height impact.
      const wantLat = clamp(predY - g.y, -2.1, 2.1);
      const wantH = clamp(predZ, 0.5, 4.1);
      ai.aimLatFt += (wantLat - ai.aimLatFt) * 0.25;
      ai.aimHFt += (wantH - ai.aimHFt) * 0.25;
    }
  } else {
    // Ready hand posture during possession.
    ai.aimLatFt += (0 - ai.aimLatFt) * 0.1;
    ai.aimHFt += (2.2 - ai.aimHFt) * 0.1;
  }

  out.keys = keys;
  out.aimLat = Math.round(ai.aimLatFt * AIM_UNITS_PER_FT);
  out.aimH = Math.round(ai.aimHFt * AIM_UNITS_PER_FT);
  return out;
}
