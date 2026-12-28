import type { Analysis, Reason } from '../sim/analysis';
import { DEFAULT_CONFIG } from '../sim/config';
import type { ShotResult } from '../sim/sim';
import type { ModeId } from './drills';

/** Each reason a goal goes in: its name in Stats, and the drill that practices it. */
export const WHY: Record<Reason, { label: string; drill: ModeId | null }> = {
  position: { label: 'Out of position', drill: 'angle' },
  read: { label: 'Moved the wrong way', drill: 'reading' },
  dropped: { label: 'Dropped under a higher shot', drill: 'reading' },
  late: { label: 'Moved too late', drill: 'repeat' },
  rebound: { label: 'Rebound', drill: null },
  tipped: { label: 'Tipped on the way in', drill: null },
  through: { label: 'Off you and in', drill: null },
  shot: { label: 'Good shot', drill: null },
};

const ft = (v: number) => `${Math.abs(v).toFixed(1)} ft`;

const sideText = (v: number) => `${ft(v)} too far to your ${v > 0 ? 'right' : 'left'}`;
const depthText = (v: number) => `${ft(v)} too ${v > 0 ? 'far out' : 'deep in the net'}`;

/** Where the goalie stood at the release, for the angle and depth drill: the score and each error that counts. */
export function positionText(a: Analysis): string {
  const { angleErr, depthErr } = a.positioning, T = DEFAULT_CONFIG.analysis;
  const off = [Math.abs(angleErr) > T.angleTolerance ? sideText(angleErr) : '', Math.abs(depthErr) > T.depthTolerance ? depthText(depthErr) : ''].filter(Boolean);
  return `Position ${Math.round(a.anticipation)}/100: ${off.length ? off.join(', ') : 'close to the right angle and depth'}.`;
}

/** One plain line on why a goal went in, or null when it was no goal. */
export function whyText(a: Analysis, r: Pick<ShotResult, 'reactionTicks'>): string | null {
  const { angleErr, depthErr } = a.positioning, T = DEFAULT_CONFIG.analysis;
  switch (a.reason) {
    case null: return null;
    case 'position':
      // Name the bigger of the two errors, each against its own tolerance.
      return Math.abs(angleErr) / T.angleTolerance >= Math.abs(depthErr) / T.depthTolerance
        ? `Out of position: ${sideText(angleErr)}.`
        : `Out of position: ${depthText(depthErr)}.`;
    case 'read': return 'Your first move went the wrong way.';
    case 'dropped': return 'You dropped, and it went over your pads.';
    case 'late': return r.reactionTicks === null ? 'You made no move after the shot.' : 'Your first move came too late.';
    case 'rebound': return 'You stopped the first shot. The rebound went in.';
    case 'tipped': return 'Tipped on the way in.';
    case 'through': return 'You got a piece of it, but it went in.';
    case 'shot': return 'Good shot: hard to stop from there.';
  }
}
