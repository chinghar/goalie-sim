import { RINK } from '../sim/config';
import { S_PUCK } from '../sim/snapshot';
import { session } from '../ui/session';
import type { Vector3 } from 'three';
import { toThree } from './coords';
import { prefersReducedMotion } from './feedbackConfig';
import { feedbackState } from './feedbackState';
import { net, startNet, stepNet } from './netCloth';

let followed = -1; // the goal the net is following

/** After every tick of a goal, live or replayed. Returns whether the net still moves. */
session.goalTick = () => {
  const p = session.prev, c = session.cur;
  if (followed !== feedbackState.seq) {
    followed = feedbackState.seq;
    startNet(p[S_PUCK]!, p[S_PUCK + 1]!, p[S_PUCK + 2]!);
  }
  return stepNet(c[S_PUCK]!, c[S_PUCK + 1]!, c[S_PUCK + 2]!, prefersReducedMotion());
};

/** The current picture shows the goal the net is following. */
export const inGoal = (): boolean => feedbackState.kind === 'goal' && followed === feedbackState.seq;

/** Where to draw the puck while it is in the net. */
export function goalPuck(out: Vector3): void {
  const a = session.alpha, w = net.puckWas, p = net.puck;
  const x = w[0]! + (p[0]! - w[0]!) * a, y = w[1]! + (p[1]! - w[1]!) * a, z = w[2]! + (p[2]! - w[2]!) * a;
  toThree(net.side * (x + RINK.goalLineX), -z * net.side, y, out);
}
