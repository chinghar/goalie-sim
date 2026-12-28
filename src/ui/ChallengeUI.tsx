import { useState } from 'react';
import { avgMs, cleanName, ranked, resultLine, shownName, stopped, type Challenge, type Row } from '../challenge/challenge';
import { CHALLENGE } from '../sim/config';
import css from './app.module.css';
import { beginChallenge, challengeUrl, currentChallenge, leaveChallenge, mineReaction, startChallenge } from './challenge';
import { useStore } from './store';

// Friend challenges UI (lazy chunk): intro card, shot-by-shot strip on the result panel, and end table.

const SYM: Record<string, string> = { S: '✓', G: '✗', M: '–' };
const marks = (r: string) => Array.from(r, (m) => SYM[m] ?? m).join('');
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const shotsAt = (c: Challenge) => `${CHALLENGE.shots} shots at ${cap(c.difficulty)}${c.level === 'pro' ? '' : `, ${cap(c.level)} shooters`}`;

export function ChallengeStrip() {
  const ch = useStore((s) => s.challenge);
  const c = currentChallenge();
  if (!ch || !c || !ch.mine.length) return null;
  const k = ch.mine.length;
  return (
    <div className={css.feedback} data-testid="challenge-strip">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <span>You</span>
        <span className={css.scorebug}>{marks(ch.mine)}</span>
      </div>
      {c.rows.map((row, i) => (
        <div key={i} data-testid={`strip-row-${i}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>{shownName(row.name)}</span>
          <span className={css.scorebug}>{marks(row.r.slice(0, k))}</span>
        </div>
      ))}
    </div>
  );
}

export function ChallengeCard() {
  const ch = useStore((s) => s.challenge);
  const name = useStore((s) => s.settings.challengeName);
  const setSettings = useStore((s) => s.setSettings);
  const [copyMsg, setCopyMsg] = useState<string | null>(null);
  const [fallbackLink, setFallbackLink] = useState<string | null>(null);
  const c = currentChallenge();
  if (!ch?.card || !c) return null;

  if (ch.card === 'intro') {
    const sender = c.rows[0]!, name = shownName(sender.name), anon = name !== sender.name;
    return (
      <div className={css.panel} data-testid="challenge-card">
        <h2>Challenge</h2>
        <p className={css.meta}>
          {`${anon ? 'A friend' : name} challenges you: ${shotsAt(c)}. ${anon ? 'They' : name} stopped ${stopped(sender.r)}.`}
        </p>
        {c.rows.length > 1 && <p className={css.meta}>{c.rows.length} players so far.</p>}
        <p className={css.note}>You face the same shots. Played at full speed.</p>
        <button type="button" className={css.primary} onClick={beginChallenge}>Start</button>
        <button type="button" className={css.secondary} onClick={leaveChallenge}>Main menu</button>
      </div>
    );
  }

  const mineRow: Row = { name: cleanName(name), r: ch.mine, ms: avgMs(ch.mine, mineReaction()) };
  const all = [...c.rows, mineRow];
  const you = all.length - 1;
  const full = c.rows.length >= CHALLENGE.maxRows;
  const table = ranked(all);
  const canShare = typeof navigator.share === 'function';

  return (
    <div className={css.panel} data-testid="challenge-card">
      <h2>Challenge complete</h2>
      <p className={css.outcome} style={{ fontSize: 20 }} data-testid="challenge-result">{resultLine(all, you)}</p>
      <p className={css.meta}>{shotsAt(c)}</p>
      <table className={css.table} style={{ marginTop: 10 }}>
        <thead>
          <tr><th>#</th><th>Player</th><th>Shots</th><th>Stop</th><th>React</th></tr>
        </thead>
        <tbody>
          {table.map(({ row, index, place }) => (
            <tr key={index} style={index === you ? { fontWeight: 700 } : undefined}>
              <td>{place}</td>
              <td>{index === you ? `${row.name} (you)` : shownName(row.name)}</td>
              <td className={css.scorebug}>{marks(row.r)}</td>
              <td>{stopped(row.r)}/{CHALLENGE.shots}</td>
              <td>{row.ms === 0 || row.ms === CHALLENGE.noReactionMs ? 'None' : `${row.ms} ms`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!full ? (
        <>
          <div className={css.field}>
            <label className={css.label} htmlFor="ch-name">Your name</label>
            <input
              id="ch-name"
              type="text"
              maxLength={CHALLENGE.nameMax}
              value={name}
              placeholder="Player"
              onChange={(e) => { setSettings({ challengeName: e.target.value }); setCopyMsg(null); setFallbackLink(null); }}
              style={{ width: '100%', padding: '6px 8px', marginTop: 4, background: '#0f1823', color: '#e8eef5', border: '1px solid #33465a', borderRadius: 6 }}
            />
          </div>
          <div className={css.btns} style={{ flexDirection: 'column' }}>
            <button
              type="button"
              className={css.primary}
              onClick={() => {
                const url = challengeUrl(name);
                if (navigator.clipboard?.writeText) {
                  void navigator.clipboard.writeText(url).then(
                    () => { setCopyMsg('Link copied.'); setFallbackLink(null); },
                    () => { setCopyMsg('Copy the link below.'); setFallbackLink(url); },
                  );
                } else {
                  setCopyMsg('Copy the link below.');
                  setFallbackLink(url);
                }
              }}
            >
              {c.rows.length > 0 ? 'Send it on' : 'Copy challenge link'}
            </button>
            {canShare && (
              <button
                type="button"
                className={css.secondary}
                onClick={() => void navigator.share({ title: 'Goalie Sim challenge', text: `I stopped ${stopped(ch.mine)} of ${CHALLENGE.shots} in Goalie Sim. Can you beat it?`, url: challengeUrl(name) }).catch(() => {})}
              >
                Share challenge
              </button>
            )}
          </div>
          {copyMsg && <p className={css.meta} role="status">{copyMsg}</p>}
          {fallbackLink && (
            <input
              type="text"
              readOnly
              value={fallbackLink}
              aria-label="Challenge link"
              onFocus={(e) => e.currentTarget.select()}
              style={{ width: '100%', padding: '6px 8px', marginTop: 4, background: '#0f1823', color: '#e8eef5', border: '1px solid #33465a', borderRadius: 6 }}
            />
          )}
        </>
      ) : (
        <p className={css.meta}>This challenge is full ({CHALLENGE.maxRows} players).</p>
      )}
      <p className={css.note}>Results are in the link and can be edited, so this is for fun with friends.</p>
      <div className={css.btns}>
        <button type="button" className={css.secondary} onClick={() => startChallenge(c)}>{c.rows.length > 0 ? 'Challenge back' : 'New challenge'}</button>
        <button type="button" className={css.secondary} onClick={leaveChallenge}>Main menu</button>
      </div>
    </div>
  );
}
