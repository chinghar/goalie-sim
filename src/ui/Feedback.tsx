import css from './app.module.css';
import { useStore } from './store';

const ft = (v: number) => `${Math.abs(v).toFixed(1)} ft`;

/** What the analysis says about the last shot: coverage, position against the suggested spot, and why a goal went in. */
export function Feedback() {
  const a = useStore((s) => s.analysis);
  const r = useStore((s) => s.result);
  if (!a || !r) return null;
  const p = a.positioning;
  const angle = Math.abs(p.angleErr) < 0.15 ? 'on the angle' : `${ft(p.angleErr)} off the angle to your ${p.angleErr > 0 ? 'right' : 'left'}`;
  const depth = Math.abs(p.depthErr) < 0.3 ? 'at the suggested depth' : p.depthErr > 0 ? `${ft(p.depthErr)} farther out than suggested` : `${ft(p.depthErr)} deeper than suggested`;
  let why: string | null = null;
  if (a.reason === 'position') why = 'Positioning: the spot it went to was open at release. Get on the angle sooner.';
  else if (a.reason === 'read') why = 'Read: your first move went the other way.';
  else if (a.reason === 'late') why = r.reactionTicks === null ? 'Late: no move after the release.' : 'Late: your first move came after most of the flight time.';
  else if (a.reason === 'shot') why = 'Good shot: you were set and moved the right way in time.';
  return (
    <div className={css.feedback} data-testid="feedback">
      {why && <><b>{why}</b><br /></>}
      Net covered at release: <span data-testid="coverage">{Math.round(a.coverage * 100)}%</span>
      <br />
      At release you were {angle}, {depth}.
      {a.read !== 'none' && <><br />First move: {a.read === 'correct' ? 'toward the puck' : 'away from the puck'}.</>}
    </div>
  );
}
