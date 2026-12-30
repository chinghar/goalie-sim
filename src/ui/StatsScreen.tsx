import { useState } from 'react';
import { LOOK } from '../render/look';
import { NET, normalizeDifficulty, type Difficulty } from '../sim/config';
import { nextShot } from './actions';
import css from './app.module.css';
import { clearHistory, download, loadHistory } from './history';
import {
  DISTANCE_LABEL, distanceBand, goalReasons, groupBy, sessions, sideOf, summarize, toCSV, ZONE_COLS, ZONE_ROWS, zoneOf,
  type ShotRecord, type Summary,
} from './stats';
import { MODE_INFO } from './drills';
import { DIFFS, Segmented } from './Segmented';
import { useStore } from './store';
import { WHY } from './Feedback';

const pct = (v: number | null) => (v === null ? '–' : v.toFixed(3).replace(/^0/, ''));
const num = (v: number | null, d = 0) => (v === null ? '–' : v.toFixed(d));
const signed = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(2);

const TYPE_LABEL = { wrist: 'Wrist', snap: 'Snap', slap: 'Slap', backhand: 'Backhand' } as const;
const SIDE_LABEL = { glove: 'Glove side', center: 'Center', blocker: 'Blocker side' } as const;

/** A share from 0 to 1 as a thin bar. The number always stands next to it. */
const Bar = ({ v }: { v: number | null }) => <span className={css.bar}><i style={{ width: `${(v ?? 0) * 100}%` }} /></span>;

/** Save percentage (shots on net) next to its count, for one group of shots. */
function Row({ label, s }: { label: string; s: Summary }) {
  return (
    <tr>
      <td>{label}</td>
      <td><span className={css.barNum}>{pct(s.svPct)}</span><Bar v={s.svPct} /></td>
      <td>{s.saves}/{s.onNet}</td>
      <td>{signed(s.gsax)}</td>
    </tr>
  );
}

function Table<K extends string | number>({ title, groups, label }: { title: string; groups: Map<K, Summary>; label: (k: K) => string }) {
  return (
    <div className={css.statBlock}>
      <h3>{title}</h3>
      <table className={css.table}>
        <thead><tr><th /><th>SV%</th><th>Saves</th><th>GSAx</th></tr></thead>
        <tbody>{[...groups].map(([k, s]) => <Row key={String(k)} label={label(k)} s={s} />)}</tbody>
      </table>
    </div>
  );
}

/** Interpolates the three zone stops (0, 0.5, 1) by save fraction. */
function zoneColor(z: readonly [string, string, string], t: number): string {
  const u = Math.min(1, Math.max(0, t)) * 2, i = Math.min(1, Math.floor(u)), f = u - i;
  const ch = (h: string, k: number) => parseInt(h.slice(1 + 2 * k, 3 + 2 * k), 16);
  return `rgb(${[0, 1, 2].map((k) => Math.round(ch(z[i], k) * (1 - f) + ch(z[i + 1], k) * f)).join(',')})`;
}

/** Save percentage in each of the nine net zones, over the net seen from behind the goalie. */
function ZoneMap({ rs }: { rs: readonly ShotRecord[] }) {
  const right = useStore((s) => s.settings.catches) === 'R'; // the glove side is drawn where the player's glove is
  const zc = LOOK.colorModes[useStore((s) => s.settings.a11y.colorMode)].zone;
  const z = groupBy(rs, (r) => (r.outcome === 'save' || r.outcome === 'goal' ? zoneOf(r.netY, r.netZ, r.scenario.goalieCatches) : null));
  const W = 300, H = (W * NET.height) / (NET.halfWidth * 2);
  return (
    <div className={css.statBlock}>
      <h3>Save % by net zone</h3>
<svg className={css.zones} viewBox={`-4 -4 ${W + 8} ${H + 4}`} role="img" aria-label="Save percentage by net zone" data-testid="zone-map">
        {[0, 1, 2].map((row) => [0, 1, 2].map((col) => {
          const s = z.get(row * 3 + col);
          const sv = s?.svPct ?? null;
          // Low to high stop of the color mode's palette; grey with no shots.
          const fill = sv === null ? '#1b2938' : zoneColor(zc, sv);
          const x = ((right ? 2 - col : col) * W) / 3, y = H - ((row + 1) * H) / 3;
          return (
            <g key={row * 3 + col}>
              <title>{`${ZONE_ROWS[row]}, ${ZONE_COLS[col].toLowerCase()}: ${s ? `${s.saves} saves on ${s.onNet} shots` : 'no shots'}`}</title>
              <rect x={x + 1} y={y + 1} width={W / 3 - 2} height={H / 3 - 2} fill={fill} />
              <text x={x + W / 6} y={y + H / 6 + 4} fill="#fff" fontSize={20} fontWeight={700} textAnchor="middle">{pct(sv)}</text>
              <text x={x + W / 6} y={y + H / 6 + 20} fill="#fff" fontSize={11} textAnchor="middle">{s ? `${s.saves}/${s.onNet}` : '0'}</text>
            </g>
          );
        }))}
        <path d={`M -2 ${H} V -2 H ${W + 2} V ${H}`} fill="none" stroke="#d3202d" strokeWidth={4} />
      </svg>
      <div className={css.zoneAxis}><span>{ZONE_COLS[right ? 2 : 0]}</span><span>{ZONE_COLS[right ? 0 : 2]}</span></div>
      <p className={css.note}>Rows: {ZONE_ROWS.join(', ')} (bottom to top).</p>
    </div>
  );
}

/** A small line chart of one value per session. */
function Spark({ title, values, fmt, testId }: { title: string; values: (number | null)[]; fmt: (v: number) => string; testId?: string }) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] !== null);
  const W = 220, H = 48;
  const lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1]));
  const X = (i: number) => (values.length > 1 ? (i / (values.length - 1)) * (W - 8) + 4 : W / 2);
  const Y = (v: number) => (hi > lo ? H - 6 - ((v - lo) / (hi - lo)) * (H - 12) : H / 2);
  const last = pts.length > 0 ? pts[pts.length - 1][1] : null;
  return (
    <div className={css.spark} data-testid={testId}>
      <span className={css.label}>{title}</span>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title} by session`}>
        <rect width={W} height={H} fill="var(--field)" />
        {pts.length > 1 && <polyline fill="none" stroke="var(--ice)" strokeWidth={2} points={pts.map(([i, v]) => `${X(i)},${Y(v)}`).join(' ')} />}
        {pts.map(([i, v]) => <circle key={i} cx={X(i)} cy={Y(v)} r={2.5} fill="#fff" />)}
      </svg>
      <span className={css.sparkValue}>{last === null ? 'no data' : `latest ${fmt(last)}`}</span>
    </div>
  );
}

/** Why the latest goals went in, and the drill for the most common reason that has one. */
function WhyGoals({ rs }: { rs: readonly ShotRecord[] }) {
  const reasons = goalReasons(rs);
  if (reasons.length === 0) return null;
  const total = reasons.reduce((n, [, k]) => n + k, 0);
  const drill = reasons.map(([r]) => WHY[r].drill).find((d) => d !== null);
  const start = () => {
    const s = useStore.getState();
    s.setSettings({ mode: drill! });
    s.set({ activePlay: null, possessionLock: null });
    nextShot(true);
  };
  return (
    <div className={css.statBlock} data-testid="why-goals">
      <h3>Why goals went in{total > 1 && ` (last ${total})`}</h3>
      <table className={css.table}>
        <tbody>{reasons.map(([r, n]) => <tr key={r}><td>{WHY[r].label}<Bar v={n / total} /></td><td>{n}</td><td>{Math.round((100 * n) / total)}%</td></tr>)}</tbody>
      </table>
      {drill && <button type="button" className={css.primary} onClick={start}>Practice: {MODE_INFO[drill].label}</button>}
    </div>
  );
}

export function Stats() {
  const set = useStore((s) => s.set);
  const [history, setHistory] = useState<readonly ShotRecord[]>(() => [...loadHistory()]);
  const [level, setLevel] = useState<Difficulty | 'all'>('all');
  const levelOf = (r: ShotRecord) => normalizeDifficulty(r.difficulty); // old records use older names
  const played = DIFFS.filter(([d]) => history.some((r) => levelOf(r) === d));
  const rs = level === 'all' ? history : history.filter((r) => levelOf(r) === level);
  const all = summarize(rs);
  const sess = sessions(rs).slice(-20);
  const [confirm, setConfirm] = useState(false);
  const stamp = () => new Date().toISOString().slice(0, 10);
  return (
    <div className={css.stats} data-testid="stats">
      <div className={css.statsHead}>
        <h2>Stats and history</h2>
        <button type="button" className={css.small} onClick={() => set({ screen: 'menu' })}>Back</button>
      </div>
      {rs.length === 0 ? (
        <div className={css.emptyStats}>
          <ZoneMap rs={rs} />
          <div>
            <p className={css.finalHead}>No shots yet</p>
            <p className={css.sub}>Face some shots and they show up here: where you get beaten, why goals go in, and how each session went.</p>
            <button type="button" className={css.primary} onClick={() => { set({ activePlay: null, possessionLock: null }); nextShot(true); }}>Face a shot</button>
          </div>
        </div>
      ) : (
        <>
          {played.length > 1 && (
            <div className={css.levels} role="group" aria-label="Difficulty">
              <Segmented value={level} options={[['all', 'All levels'], ...played]} onChange={setLevel} />
            </div>
          )}
          <div className={css.statLine}>
            <div><b data-testid="stat-svpct">{pct(all.svPct)}</b><span>save % ({all.saves}/{all.onNet} on net)</span></div>
            <div><b data-testid="stat-shots">{all.shots}</b><span>shots</span></div>
            <div><b>{signed(all.gsax)}</b><span>goals saved above expected</span></div>
            <div><b>{num(all.reactionMs)}</b><span>ms avg first reaction</span></div>
            <div><b>{num(all.anticipation)}</b><span>avg anticipation (0–100)</span></div>
            <div><b>{all.readPct === null ? '–' : `${Math.round(all.readPct * 100)}%`}</b><span>first reads correct</span></div>
          </div>
          <div className={css.statGrid}>
            <ZoneMap rs={rs} />
            <WhyGoals rs={rs} />
            <Table title="By shot type" groups={groupBy(rs, (r) => r.shotType)} label={(k) => TYPE_LABEL[k]} />
            <Table title="By distance" groups={groupBy(rs, (r) => distanceBand(r.distanceFt))} label={(k) => DISTANCE_LABEL[k]} />
            <Table title="Screened" groups={groupBy(rs, (r) => (r.traffic === 'screen' ? 'Screened' : 'Clear view'))} label={(k) => k} />
            <Table title="By side" groups={groupBy(rs, (r) => sideOf(r.netY, r.scenario.goalieCatches))} label={(k) => SIDE_LABEL[k]} />
          </div>
          <p className={css.note}>
            Expected goals come from this simulator's own model of distance, angle, shot type and traffic. They are an estimate for
            comparing your sessions here, not real-world data. Anticipation scores how close you were to the suggested angle and depth
            when the shot was released.
          </p>
          <h3>Trends by session (last {sess.length})</h3>
          <div className={css.sparks}>
            <Spark title="Save %" values={sess.map((s) => s.svPct)} fmt={(v) => pct(v)} testId="trend-svpct" />
            <Spark title="First reaction (ms)" values={sess.map((s) => s.reactionMs)} fmt={(v) => v.toFixed(0)} />
            <Spark title="Anticipation" values={sess.map((s) => s.anticipation)} fmt={(v) => v.toFixed(0)} />
            <Spark title="Goals saved above expected" values={sess.map((s) => s.gsax)} fmt={signed} />
          </div>
          <h3>Sessions</h3>
          <table className={css.table}>
            <thead><tr><th>Started</th><th>Shots</th><th>SV%</th><th>GSAx</th><th>Reaction</th></tr></thead>
            <tbody>
              {[...sess].reverse().map((s) => (
                <tr key={s.id}>
                  <td>{new Date(s.start).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</td>
                  <td>{s.shots}</td>
                  <td>{pct(s.svPct)}</td>
                  <td>{signed(s.gsax)}</td>
                  <td>{num(s.reactionMs)}{s.reactionMs !== null && ' ms'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {rs.length > 0 && <div className={css.btns}>
        <button type="button" className={css.secondary} onClick={() => download(`goalie-sim-${stamp()}.json`, JSON.stringify(history, null, 1), 'application/json')}>Export JSON</button>
        <button type="button" className={css.secondary} onClick={() => download(`goalie-sim-${stamp()}.csv`, toCSV(history), 'text/csv')}>Export CSV</button>
        {!confirm ? (
          <button type="button" className={css.secondary} onClick={() => setConfirm(true)}>Clear history</button>
        ) : (
          <button type="button" className={css.danger} onClick={() => { clearHistory(); setConfirm(false); setHistory([]); setLevel('all'); }}>Delete all {history.length} shots</button>
        )}
      </div>}
    </div>
  );
}
