import { useEffect, useRef, type ReactNode } from 'react';
import { getNhlTeam } from '../fullgame/nhlTeams';
import { continueLabel, type SavedGame } from './gameSave';
import { MatchupPicker } from './MatchupPicker';
import ui from './app.module.css';
import css from './menu.module.css';
import { useFadeOut } from './exit';

// The full game and 3-on-3 overtime on the main menu: the saved game's card, and the dialogs that start one.
const fg = () => import('./fullgame');
const ot = () => import('./overtime');

export type GameDialog = 'abandon' | 'new' | 'over' | 'ot';

/** The saved game as a scorebug: the returning player's first choice. */
export function ContinueCard({ game }: { game: SavedGame }) {
  const { summary: s, homeTeam, awayTeam } = game;
  const team = (abbr: string | undefined, fallback: string, score: number) => (
    <span className={css.team} style={{ borderColor: (abbr && getNhlTeam(abbr)?.primary) || undefined }}>
      <span>{abbr ?? fallback}</span><b>{score}</b>
    </span>
  );
  return (
    <button type="button" className={css.resume} data-primary aria-label={continueLabel(s, homeTeam, awayTeam)} onClick={() => void fg().then((m) => m.continueGame())}>
      <span className={css.bug}>
        {team(homeTeam, 'Home', s.home)}
        {team(awayTeam, 'Away', s.away)}
      </span>
      <span className={css.resumeGo}><b>Continue</b><span>{s.period === 'SO' ? 'Shootout' : s.period === 'OT' ? 'Overtime' : ['', '1st period', '2nd period', '3rd period'][s.period]}</span></span>
    </button>
  );
}

/** A modal dialog: the browser keeps the focus inside, closes on Escape and gives the focus back. */
function Modal({ label, onClose, children, wide }: { label: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useFadeOut(ref);
  useEffect(() => {
    const d = ref.current!, from = document.activeElement as HTMLElement | null;
    if (!d.open) d.showModal();
    // Start on the choice that loses nothing: play the matchup shown, or keep the game.
    d.querySelector<HTMLElement>('[data-primary], [data-back]:not(:has(~ [data-primary]))')?.focus();
    return () => { d.close(); from?.focus(); };
  }, []);
  return <dialog ref={ref} className={wide ? css.dialogWide : css.dialog} aria-label={label} onCancel={(e) => { e.preventDefault(); onClose(); }}>{children}</dialog>;
}

export function GameDialogs({ open, setOpen }: { open: GameDialog | null; setOpen: (d: GameDialog | null) => void }) {
  if (!open) return null;
  const close = () => setOpen(null);
  if (open === 'abandon') {
    return (
      <Modal label="Abandon game" onClose={close}>
        <h2>Start a new game?</h2>
        <p>Abandon the game in progress? It counts as a loss.</p>
        <div className={css.dialogBtns}>
          <button type="button" className={ui.secondary} data-back onClick={close}>Keep my game</button>
          <button type="button" className={ui.danger} onClick={() => setOpen('over')}>Abandon game</button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal label="Matchup" onClose={close} wide key="matchup">
      <MatchupPicker
        title={open === 'ot' ? '3-on-3 overtime' : 'Full game'}
        onStart={(home, away, youAreHome) => {
          close();
          if (open === 'ot') void ot().then((m) => m.startOvertime('goalie', home, away, youAreHome));
          else void fg().then((m) => (open === 'over' ? m.newGameOver(home, away, youAreHome) : m.startGame(home, away, youAreHome)));
        }}
        onCancel={close}
      />
    </Modal>
  );
}
