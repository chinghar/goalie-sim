import { lazy, Suspense } from 'react';
import { replay, nextShot, takeOffer } from './actions';
import css from './app.module.css';
import { describeSpot, NetDiagram } from './NetDiagram';
import { DrillResult } from './DrillUI';
import { isRoutine } from './drills';
import { keyHint } from './bindings';
import { useFresh } from './exit';
import { useStore } from './store';
import { PHONE, useMedia } from './screen';
import { useTouchActive } from './TouchControls';
import { DIFFS } from './Segmented';
import { positionText, shotLine, whyText } from './Feedback';
import { DEFAULT_CONFIG, type Difficulty } from '../sim/config';
import type { ShotResult } from '../sim/sim';

// Clip export needs the browser's recorder and canvas capture; the recorder code loads on first use.
const CAN_CLIP = 'MediaRecorder' in window && 'captureStream' in HTMLCanvasElement.prototype;
const clipModule = () => import('./clipRecorder');
const ChallengeStrip = lazy(() => import('./ChallengeUI').then((m) => ({ default: m.ChallengeStrip })));

const LABEL = { save: 'SAVE', goal: 'GOAL', post: 'POST', crossbar: 'CROSSBAR', miss: 'MISS' } as const;
/** A shot a defender stopped is no miss. */
const isBlocked = (r: ShotResult) => r.outcome === 'miss' && r.blockedByDefender;
const labelOf = (r: ShotResult) => (isBlocked(r) ? 'BLOCKED' : LABEL[r.outcome]);
const TRAFFIC = { none: '', screen: 'screened', tip: 'tipped', deflection: 'deflected' } as const;
const MOTION = { clean: '', wobble: 'wobbling', knuckle: 'knuckling' } as const;
const PART = { padL: 'left pad', padR: 'right pad', torso: 'body', head: 'mask', glove: 'glove', blocker: 'blocker', blade: 'stick', paddle: 'stick' } as const;
const SAVE_LABEL: Record<string, string> = {
  glove: 'Glove save', blocker: 'Blocker save', pad: 'Pad save', butterfly: 'Butterfly save',
  lateralPad: 'Lateral pad save', desperation: 'Desperation split save', chest: 'Chest save',
  stick: 'Stick save', standing: 'Standing save', recovery: 'Recovery save',
};

const levelName = (d: Difficulty) => DIFFS.find(([id]) => id === d)![1];

export function ResultPanel() {
  const result = useStore((s) => s.result);
  const scale = useStore((s) => s.resultScale);
  const lagMs = useStore((s) => s.settings.lagMs);
  const replayActive = useStore((s) => s.replayActive);
  const replayResult = useStore((s) => s.replayResult);
  const clip = useStore((s) => s.clip);
  const clipFile = useStore((s) => s.clipFile);
  const shootout = useStore((s) => s.shootout);
  const game = useStore((s) => s.game);
  const challenge = useStore((s) => s.challenge);
  const embed = useStore((s) => s.embed);
  const tutorial = useStore((s) => s.tutorialStep);
  const guess = useStore((s) => s.guess);
  const choice = useStore((s) => s.choice);
  const analysis = useStore((s) => s.analysis);
  const keys = useStore((s) => s.settings.a11y.keys);
  const offer = useStore((s) => s.offer);
  const touch = useTouchActive();
  const drills = !shootout && !game && !challenge && !embed; // the other modes keep the drill setting, but play their own shots
  const mode = useStore((s) => s.settings.mode);
  const routineDone = useStore((s) => s.drill.finished) && isRoutine(mode) && drills;
  const compact = useMedia(PHONE) && touch;
  const flash = useFresh(result), noted = useFresh(game?.note);
  if (!result || tutorial !== null || game?.card || game?.forward === 'soon' || challenge?.card) return null;
  let reaction = 'No reaction';
  if (result.reactionTicks !== null) {
    const ms = (result.reactionTicks / 240) * 1000 - lagMs * scale;
    reaction = `${Math.max(0, Math.round(ms))} ms${scale !== 1 ? ` (sim time, ${scale}x)` : ''}`;
  }
  // The angle drill says where the goalie stood, on every shot.
  const why = !analysis || guess !== null || choice !== null ? null : drills && mode === 'angle' ? positionText(analysis) : whyText(analysis, result);
  // In a full game play goes on, so the whole panel makes room but for its buttons; elsewhere the details stay to be read.
  const details = flash || !game;
  const accentClass = !flash ? '' : result.outcome === 'save' ? css.resultSave
    : result.outcome === 'goal' ? css.resultGoal
    : result.outcome === 'post' || result.outcome === 'crossbar' ? css.resultPost
    : '';
  const shooter = shootout?.shooter;
  const shotHeadline = shotLine(result) + (shooter ? ` — ${shooter}` : '');
  const shotMods = [
    `${result.handedness === 'L' ? 'Left' : 'Right'}-handed`,
    result.screened ? 'screened' : (result.traffic !== 'none' && result.redirected ? TRAFFIC[result.traffic] : ''),
    result.blockedByDefender && result.outcome !== 'miss' ? 'off a defender' : '',
    MOTION[result.puckMotion],
  ].filter(Boolean).join(', ');
  const contactSummary = result.contactPart
      ? [
          result.saveKind ? SAVE_LABEL[result.saveKind] : '',
          result.covered ? 'Covered (whistle)' : result.clearedByDefender ? 'Cleared by D' : result.controlled ? `Caught in ${PART[result.contactPart]}` : result.rebound ? `Rebound off ${PART[result.contactPart]} (${Math.round(result.reboundMph)} mph)` : '',
          result.reboundShots > 0 ? `${result.reboundShots} rebound ${result.reboundShots === 1 ? 'shot' : 'shots'}` : '',
        ].filter(Boolean).join(', ')
      : '';
  return (
    <div className={`${touch ? css.resultTop : css.result} ${accentClass}`} data-testid="result">
      {flash && <div className={css.resultHead}>
        <p className={`${css.outcome} ${css[result.outcome]}`} data-testid="outcome">{labelOf(result)}</p>
        <span className={css.resultSpeed}>{Math.round(result.speedMph)} mph</span>
      </div>}
      {details && <><p className={`${css.meta} ${css.why}`}>
        {shotHeadline}
        {/* On a phone the reason takes this line's room. */}
        {shotMods && <span hidden={compact && why !== null}><span className={css.note}>{shotMods}</span></span>}
        {why && <> <b data-testid="why">{why}</b></>}
        {shootout?.note && <> <b data-testid="shootout-note">{shootout.note}</b></>}
      </p>
      <NetDiagram catches={result.catches} y={result.netY} z={result.netZ} width={compact ? 132 : 238} guess={guess} />
      {drills && <DrillResult />}
      <div className={css.statList}>
        <span className={css.statKey}>{isBlocked(result) ? 'Headed' : 'Spot'}</span>
        <span className={css.statVal}>{result.netY !== null && result.netZ !== null ? describeSpot(result.netY, result.netZ, result.catches) : 'Short of net'}</span>
        <span className={css.statKey}>Range</span>
        <span className={css.statVal}>{Math.round(result.distanceFt)} ft, {Math.round(result.angleDeg)}°</span>
        {contactSummary && (
          <>
            <span className={css.statKey}>Contact</span>
            <span className={css.statVal}>{contactSummary}</span>
          </>
        )}
        {/* Shot reading and Pick the save stop at the release, so there is no reaction to time. */}
        {guess === null && choice === null && (
          <>
            <span className={css.statKey}>Reaction</span>
            <span className={css.statVal}>
              <span data-testid="reaction">{reaction}</span>
              {lagMs > 0 && result.reactionTicks !== null && <span className={css.note}> (−{lagMs} ms)</span>}
            </span>
          </>
        )}
      </div>
      </>}
      {noted && <p className={css.meta} data-testid="game-note">{game!.note}</p>}
      {challenge && <Suspense fallback={null}><ChallengeStrip /></Suspense>}
      {replayActive && (
        <p className={css.meta} data-testid="replay-outcome">
          Replay: {replayResult ? labelOf(replayResult) : '…'}
        </p>
      )}
      <div className={css.btns}>
        {drills && offer && !replayActive && (
          <p className={css.offer} data-testid="offer">
            Last {DEFAULT_CONFIG.levelOffer.every} at {levelName(offer.from)}: {offer.saves} saved.{' '}
            <button type="button" className={css.small} onClick={takeOffer}>Try {levelName(offer.to)}</button>
          </p>
        )}
        <button type="button" className={css.secondary} onClick={replay}>Replay{!touch && <small>{keyHint(keys, 'replay')}</small>}</button>
        {CAN_CLIP && !embed && <button type="button" className={css.secondary} disabled={clip === 'rec'} onClick={() => void clipModule().then((m) => m.saveClip())}>Save clip</button>}
        {clip === 'ready' && clipFile && (
          <>
            {/* share() runs in the tap itself: phones refuse it later. A cancelled share keeps both buttons. */}
            <button type="button" className={css.secondary} onClick={() => navigator.share({ files: [clipFile] }).then(() => useStore.getState().set({ clip: 'idle', clipFile: null }), () => {})}>Share clip</button>
            <button type="button" className={css.secondary} onClick={() => void clipModule().then((m) => m.downloadClip())}>Download clip</button>
          </>
        )}
        {/* After a routine's last shot, its summary has the buttons. */}
        {!routineDone && <button type="button" className={css.primary} onClick={() => nextShot()}>{embed ? 'Try again' : game?.forward ? (game.forward === 'fast' ? 'Skip' : 'Fast forward') : game || challenge ? 'Next shot' : shootout ? 'Back to shootout' : 'Next'}{!touch && <small>{keyHint(keys, 'next')}</small>}</button>}
      </div>
    </div>
  );
}
