import { FEEDBACK, prefersReducedMotion } from './feedbackConfig';

export type FeedbackKind = 'none' | 'save' | 'goal' | 'post';
export type ScoringTeam = 'home' | 'away' | null;

/** Zero-allocation mutable visual feedback state, driven by session outcomes and read by 3D/HUD effects. */
export const feedbackState = {
  kind: 'none' as FeedbackKind,
  scoringTeam: null as ScoringTeam,
  savingTeam: null as ScoringTeam,
  t0: 0,
  hitX: 0,
  hitY: 0,
  hitZ: 0,
  hitStopUntil: 0,
  seq: 0,
};

export function triggerFeedback(
  outcome: string,
  x: number,
  y: number,
  z: number,
  scoringTeam: ScoringTeam = null,
  savingTeam: ScoringTeam = null,
): void {
  const kind: FeedbackKind = outcome === 'save' ? 'save'
    : outcome === 'goal' ? 'goal'
    : outcome === 'post' || outcome === 'crossbar' ? 'post'
    : 'none';
  if (kind === 'none') return;
  const now = performance.now();
  feedbackState.kind = kind;
  feedbackState.scoringTeam = kind === 'goal' ? (scoringTeam ?? 'away') : null;
  feedbackState.savingTeam = kind === 'save' ? (savingTeam ?? 'home') : null;
  feedbackState.t0 = now;
  feedbackState.hitX = x;
  feedbackState.hitY = y;
  feedbackState.hitZ = z;
  feedbackState.seq++;
  // Brief visual-only hit-stop on save impact (never alters physics or next-shot input fairness).
  feedbackState.hitStopUntil = kind === 'save' && !prefersReducedMotion() ? now + FEEDBACK.hitStopMs : 0;
}

export function clearFeedback(): void {
  feedbackState.kind = 'none';
  feedbackState.scoringTeam = null;
  feedbackState.savingTeam = null;
  feedbackState.t0 = 0;
  feedbackState.hitStopUntil = 0;
}
