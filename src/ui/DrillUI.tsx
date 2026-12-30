import { nextShot, submitChoice, submitGuess, toMenu } from './actions';
import css from './app.module.css';
import { bestChoice, isRoutine, MODE_INFO, MODE_ORDER, ROUTINE_LENGTH, SAVE_CHOICES, SAVE_CHOICES_RIGHT, type ModeId } from './drills';
import { NetDiagram } from './NetDiagram';
import { session } from './session';
import { useStore } from './store';

const mean = (xs: readonly number[]) => (xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const CHOICE_LABEL = Object.fromEntries(SAVE_CHOICES) as Record<(typeof SAVE_CHOICES)[number][0], string>;

/** Mode picker with a one-line description. */
export function ModeSelect() {
  const mode = useStore((s) => s.settings.mode);
  const readingStyle = useStore((s) => s.settings.readingStyle);
  const setSettings = useStore((s) => s.setSettings);
  return (
    <div className={css.field}>
      <span className={css.label}>Mode</span>
      <select value={mode} onChange={(e) => setSettings({ mode: e.target.value as ModeId })} aria-label="Mode">
        {MODE_ORDER.map((m) => <option key={m} value={m}>{MODE_INFO[m].label}</option>)}
      </select>
      <p className={css.note}>{MODE_INFO[mode].desc}</p>
      {mode === 'reading' && (
        <label className={css.check}>
          <input type="checkbox" checked={readingStyle === 'blackout'} onChange={(e) => setSettings({ readingStyle: e.target.checked ? 'blackout' : 'freeze' })} />
          Black out the view at release (instead of freezing it)
        </label>
      )}
    </div>
  );
}

const savesText = (n: number) => `${n} ${n === 1 ? 'save' : 'saves'}`;

/** One line for the HUD: the mode and the run's progress or score. */
export function useDrillStatus(): string {
  const mode = useStore((s) => s.settings.mode);
  const d = useStore((s) => s.drill);
  const shown = useStore((s) => s.result !== null); // the finished shot stays the current one until the next starts
  const label = MODE_INFO[mode].label;
  const n = Math.max(1, d.i + (shown ? 0 : 1));
  const avg = mean(d.scores);
  if (isRoutine(mode)) return `${label} ${Math.min(n, ROUTINE_LENGTH)}/${ROUTINE_LENGTH} · ${savesText(d.saves)}`;
  if (mode === 'reading') return avg === null ? label : `${label} · avg miss ${avg.toFixed(1)} ft (${d.scores.length})`;
  if (mode === 'angle') return avg === null ? label : `${label} · avg ${Math.round(avg)}/100 (${d.scores.length})`;
  if (mode === 'tracking') return avg === null ? label : `${label} · avg ${Math.round(avg)}% on the puck (${d.scores.length})`;
  if (mode === 'imported') {
    const all = useStore.getState().imported.length;
    return all ? `${label} ${((n - 1) % all) + 1}/${all} · ${savesText(d.saves)}` : label;
  }
  if (mode === 'pick') return d.scores.length === 0 ? label : `${label} · ${d.scores.filter((x) => x === 1).length}/${d.scores.length} best picks · ${savesText(d.saves)}`;
  return label;
}

/** Prompts at the release (read the shot, pick the save) and the blackout overlay. */
export function DrillPrompt() {
  const prompt = useStore((s) => s.prompt);
  const blackout = useStore((s) => s.blackout);
  const right = prompt !== null && session.sim?.goalie.catches === 'R'; // the shot in play, even if the setting has just changed
  const choices = right ? SAVE_CHOICES_RIGHT : SAVE_CHOICES;
  return (
    <>
      {blackout && <div className={css.blackout} data-testid="blackout" />}
      {prompt === 'read' && (
        <div className={css.prompt} data-testid="read-prompt">
          <h3>Where will it cross the goal line?</h3>
          <p className={css.note}>Click the spot. The net is seen from behind you: glove side on the {right ? 'right' : 'left'}.</p>
          <NetDiagram catches={right ? 'R' : 'L'} y={null} z={null} width={300} onPick={submitGuess} />
        </div>
      )}
      {prompt === 'pick' && (
        <div className={css.prompt} data-testid="pick-prompt">
          <h3>Pick the save</h3>
          <div className={css.choices}>
            {choices.map(([c, label]) => (
              <button key={c} type="button" className={css.secondary} onClick={() => submitChoice(c)}>{label}</button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** Drill lines for the result panel. */
export function DrillResult() {
  const mode = useStore((s) => s.settings.mode);
  const r = useStore((s) => s.result);
  const guess = useStore((s) => s.guess);
  const choice = useStore((s) => s.choice);
  const trackPct = useStore((s) => s.trackPct);
  if (!r) return null;
  if (mode === 'reading' && guess) {
    return (
      <p className={css.meta} data-testid="read-result">
        Your read (ring): {guess.err === null ? 'the puck never reached the net' : `${guess.err.toFixed(1)} ft from where it crossed`}
      </p>
    );
  }
  if (mode === 'pick') {
    const best = bestChoice(r.netY, r.netZ, r.catches);
    return (
      <p className={css.meta} data-testid="pick-result">
        You picked: {choice ? CHOICE_LABEL[choice] : 'nothing'}.{best && ` Best pick for that spot: ${CHOICE_LABEL[best]}.`}
      </p>
    );
  }
  if (mode === 'tracking' && trackPct !== null) return <p className={css.meta}>Cursor on the puck: {Math.round(trackPct)}% of the time</p>;
  return null;
}

/** End of a routine: the score, and run it again or go back. */
export function DrillSummary() {
  const mode = useStore((s) => s.settings.mode);
  const d = useStore((s) => s.drill);
  const shootout = useStore((s) => s.shootout);
  if (!d.finished || !isRoutine(mode) || shootout) return null;
  const best = mode === 'daily' ? d.best : null;
  return (
    <div className={css.summary} data-testid="drill-summary">
      <h2>{MODE_INFO[mode].label} done</h2>
      <p className={css.meta}>
        {savesText(d.saves)} on {d.onNet} shots on net ({ROUTINE_LENGTH} shots).
        {best !== null && <><br />Today's best: {savesText(best)}.</>}
      </p>
      <button type="button" className={css.primary} onClick={() => nextShot(true)}>Run it again</button>
      <button type="button" className={css.secondary} onClick={toMenu}>Main menu</button>
    </div>
  );
}

