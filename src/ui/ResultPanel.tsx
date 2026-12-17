import { replay, nextShot } from './actions';
import css from './app.module.css';
import { describeSpot, NetDiagram } from './NetDiagram';
import { useStore } from './store';

const LABEL = { save: 'SAVE', goal: 'GOAL', post: 'POST', crossbar: 'CROSSBAR', miss: 'MISS' } as const;
const TYPE = { wrist: 'Wrist shot', snap: 'Snap shot', slap: 'Slap shot', backhand: 'Backhand' } as const;

export function ResultPanel() {
  const result = useStore((s) => s.result);
  const scale = useStore((s) => s.resultScale);
  const lagMs = useStore((s) => s.settings.lagMs);
  const replayActive = useStore((s) => s.replayActive);
  const replayResult = useStore((s) => s.replayResult);
  const tutorial = useStore((s) => s.tutorialStep);
  if (!result || tutorial !== null) return null;
  let reaction = 'No reaction';
  if (result.reactionTicks !== null) {
    const ms = (result.reactionTicks / 240) * 1000 - lagMs * scale;
    reaction = `${Math.max(0, Math.round(ms))} ms${scale !== 1 ? ` (sim time, ${scale}x)` : ''}`;
  }
  return (
    <div className={css.result} data-testid="result">
      <p className={`${css.outcome} ${css[result.outcome]}`} data-testid="outcome">{LABEL[result.outcome]}</p>
      <p className={css.meta}>
        {TYPE[result.shotType]} · {Math.round(result.speedMph)} mph · {result.handedness === 'L' ? 'left' : 'right'}-handed
      </p>
      <NetDiagram y={result.netY} z={result.netZ} width={238} />
      <p className={css.meta}>
        Location: {result.netY !== null && result.netZ !== null ? describeSpot(result.netY, result.netZ) : 'short of the net'}
        <br />
        First reaction: <span data-testid="reaction">{reaction}</span>
        {lagMs > 0 && result.reactionTicks !== null && <span className={css.note}> (−{lagMs} ms input lag)</span>}
      </p>
      {replayActive && (
        <p className={css.meta} data-testid="replay-outcome">
          Replay: {replayResult ? LABEL[replayResult.outcome] : '…'}
        </p>
      )}
      <div className={css.btns}>
        <button type="button" className={css.secondary} onClick={replay}>Replay (R)</button>
        <button type="button" className={css.secondary} onClick={() => nextShot()}>Next (N)</button>
      </div>
    </div>
  );
}
