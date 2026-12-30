import { useState } from 'react';
import { getNhlTeam, NHL_TEAMS, resolveMatchupJerseys, teamRating, type NhlDivision } from '../fullgame/nhlTeams';
import ui from './app.module.css';
import css from './menu.module.css';
import { loadLastMatchup, saveLastMatchup } from './gameSave';
import { DIFFS, Segmented } from './Segmented';
import { useStore } from './store';
import { JerseyIcon, TeamBadge } from './TeamBadge';

const DIVISIONS: readonly NhlDivision[] = ['Atlantic', 'Metropolitan', 'Central', 'Pacific'];

function TeamSelect({
  label, roleTag, value, other, jersey, onChange,
}: {
  label: string;
  roleTag: string;
  value: string;
  other: string;
  jersey: { base: string; trim: string; accent: string; isWhite: boolean };
  onChange: (abbr: string) => void;
}) {
  const team = getNhlTeam(value);
  return (
    <div className={css.side} style={{ borderColor: jersey.trim }}>
      <div className={css.sideHead}><span>{label}</span><b>{roleTag}</b></div>
      <div className={css.sideTeam}>
        <TeamBadge abbr={value} size="lg" />
        <strong>{value}</strong>
        <JerseyIcon base={jersey.base} trim={jersey.trim} accent={jersey.accent} />
      </div>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {DIVISIONS.map((div) => (
          <optgroup key={div} label={div}>
            {NHL_TEAMS.filter((t) => t.division === div).map((t) => (
              <option key={t.abbr} value={t.abbr} disabled={t.abbr === other}>
                {t.abbr} — {t.city} {t.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {team && (
        <div className={css.ratings}>
          <span>{jersey.isWhite ? 'Road White' : 'Home Dark'}</span>
          {([['Attack', teamRating(team.offense)], ['Team Goals', teamRating(team.scoring)]] as const).map(([name, v]) => (
            <span key={name}>{name} <b>{v}</b><i style={{ width: `${v}%` }} /></span>
          ))}
        </div>
      )}
    </div>
  );
}

export function MatchupPicker({
  title = 'Full game', onStart, onCancel,
}: { title?: string; onStart: (home: string, away: string, youAreHome: boolean) => void; onCancel: () => void }) {
  const initial = loadLastMatchup();
  const [yourTeam, setYourTeam] = useState(initial.home);
  const [oppTeam, setOppTeam] = useState(initial.away);
  const [youAreHome, setYouAreHome] = useState(initial.youAreHome);
  const setSettings = useStore((s) => s.setSettings);
  const [difficulty, setDifficulty] = useState(useStore.getState().settings.difficulty);
  const jerseys = resolveMatchupJerseys(yourTeam, oppTeam, youAreHome);

  const swap = () => { setYourTeam(oppTeam); setOppTeam(yourTeam); };
  const randomize = () => {
    const i = Math.floor(Math.random() * NHL_TEAMS.length);
    let j = Math.floor(Math.random() * (NHL_TEAMS.length - 1));
    if (j >= i) j++;
    setYourTeam(NHL_TEAMS[i]!.abbr);
    setOppTeam(NHL_TEAMS[j]!.abbr);
  };
  const go = () => {
    saveLastMatchup(yourTeam, oppTeam, youAreHome);
    setSettings({ difficulty }); // the one setting free play uses too; Cancel leaves it alone
    onStart(yourTeam, oppTeam, youAreHome);
  };

  return (
    <div data-testid="nhl-matchup-picker">
      <h2>{title}</h2>
      <div className={css.sides}>
        <TeamSelect
          label="Your Team (Goalie)"
          roleTag={youAreHome ? 'HOME' : 'AWAY'}
          value={yourTeam}
          other={oppTeam}
          jersey={jerseys.your}
          onChange={setYourTeam}
        />
        <TeamSelect
          label="Opponent"
          roleTag={youAreHome ? 'AWAY' : 'HOME'}
          value={oppTeam}
          other={yourTeam}
          jersey={jerseys.opp}
          onChange={setOppTeam}
        />
        <span className={css.versus} aria-hidden="true">{youAreHome ? 'VS' : '@'}</span>
      </div>
      <div className={css.matchRow}>
        <div className={css.matchLevel} role="group" aria-label="Difficulty">
          <span className={css.label}>Difficulty</span>
          <Segmented value={difficulty} options={DIFFS} onChange={setDifficulty} />
        </div>
        <div className={css.matchTools}>
          <button type="button" className={ui.secondary} onClick={swap}>Swap</button>
          <button type="button" className={ui.secondary} onClick={randomize}>Random</button>
          <button type="button" className={ui.secondary} onClick={() => setYouAreHome((v) => !v)}>
            {youAreHome ? 'Switch to Away' : 'Switch to Home'}
          </button>
        </div>
      </div>
      <p className={ui.note}>Unofficial fan game. Not affiliated with or endorsed by the NHL, its teams or its players.</p>
      <div className={css.dialogBtns}>
        <button type="button" className={ui.secondary} data-back onClick={onCancel}>Cancel</button>
        <button type="button" className={ui.primary} data-primary onClick={go}>
          Play {yourTeam} {youAreHome ? 'vs' : '@'} {oppTeam}
        </button>
      </div>
    </div>
  );
}
