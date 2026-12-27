import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { DEFAULT_CONFIG, NET, RINK, TICK_HZ } from '../sim/config';
import { compilePlay, DEFENDER_JOBS, TENDENCIES, validatePlay, type CompiledPlay, type DefenderJob, type Play, type PlayEvent, type Tendency } from '../sim/play';
import { PLAY_PRESET_IDS, PLAY_PRESETS } from '../sim/plays';
import { createRng } from '../sim/rng';
import { nextShot, playFromEditor, toMenu } from './actions';
import { parseShots } from './importShots';
import { parsePlayText } from './textPlay';
import css from './app.module.css';
import { addSkater, blankPlay, deleteSaved, embedSnippet, encodeShare, loadSaved, mirrorPlay, remixPlay, removeSkater, savePlay } from './playEdit';
import { useStore } from './store';
import { useTouchActive } from './TouchControls';

const JOB_LABEL: Record<DefenderJob, string> = { path: 'Follow path', block: 'Block the shot', lane: 'Cover the passing lane', netFront: 'Stand in front of the net' };
const TEND_LABEL: Record<Tendency, string> = { mixed: 'Anywhere', gloveHigh: 'Glove high', blockerHigh: 'Blocker high', low: 'Low corners', fiveHole: 'Five-hole', farSide: 'Far side' };
const SKATE_FPS = 20; // default skating speed for new waypoints
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 20) / 20;

/** Sim point from a pointer event on the map (svg y is -sim y, so +y is up: the goalie's right). */
function toSim(svg: SVGSVGElement, e: { clientX: number; clientY: number }): { x: number; y: number } {
  const pt = svg.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
  return { x: Math.max(-1, Math.min(99, p.x)), y: Math.max(-41, Math.min(41, -p.y)) };
}

function Rink() {
  const gy = 14.5 + Math.sqrt(28 * 28 - (RINK.goalLineX - 72) ** 2);
  return (
    <g>
      <path d="M -2 -42.5 L 72 -42.5 A 28 28 0 0 1 100 -14.5 L 100 14.5 A 28 28 0 0 1 72 42.5 L -2 42.5 Z" fill="#eef3f8" stroke="#4a5a6c" strokeWidth={0.6} />
      <line x1={0} y1={-42.5} x2={0} y2={42.5} stroke="#c8293e" strokeWidth={1} />
      <line x1={RINK.blueLineX} y1={-42.5} x2={RINK.blueLineX} y2={42.5} stroke="#2a62c9" strokeWidth={1} />
      <line x1={RINK.goalLineX} y1={-gy} x2={RINK.goalLineX} y2={gy} stroke="#c8293e" strokeWidth={0.25} />
      {[-22, 22].map((y) => (
        <g key={y}>
          <circle cx={69} cy={y} r={15} fill="none" stroke="#c8293e" strokeWidth={0.25} />
          <circle cx={69} cy={y} r={0.9} fill="#c8293e" />
        </g>
      ))}
      <path d={`M ${RINK.goalLineX} -6 A 6 6 0 0 0 ${RINK.goalLineX} 6 Z`} fill="#a9d1f0" stroke="#c8293e" strokeWidth={0.25} />
      <rect x={RINK.goalLineX} y={-NET.halfWidth} width={NET.depth} height={NET.halfWidth * 2} fill="#fff" stroke="#c8293e" strokeWidth={0.4} />
    </g>
  );
}

interface MapProps {
  play: Play;
  cp: CompiledPlay | null;
  scrub: number;
  sel: string | null;
  adding: boolean;
  onSelect: (id: string) => void;
  onMove: (id: string, k: number, x: number, y: number) => void;
  onAdd: (x: number, y: number) => void;
}

function RinkMap({ play, cp, scrub, sel, adding, onSelect, onMove, onAdd }: MapProps) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; k: number } | null>(null);
  const tick = cp ? Math.min(Math.round(scrub * TICK_HZ), cp.releaseTick) : 0;
  const trackLine = (i: number) => {
    if (!cp) return '';
    const pts: string[] = [];
    for (let t = 0; t <= cp.releaseTick; t += 6) {
      const o = (t * cp.n + i) * 4;
      pts.push(`${cp.track[o]!.toFixed(2)},${(-cp.track[o + 1]!).toFixed(2)}`);
    }
    return pts.join(' ');
  };
  const puckLine = () => {
    if (!cp) return '';
    const pts: string[] = [];
    for (let t = 0; t <= cp.releaseTick; t += 6) pts.push(`${cp.puck[t * 2]!.toFixed(2)},${(-cp.puck[t * 2 + 1]!).toFixed(2)}`);
    return pts.join(' ');
  };
  const down = (e: RPointerEvent<SVGElement>, id: string, k: number) => {
    e.stopPropagation();
    onSelect(id);
    drag.current = { id, k };
    svg.current?.setPointerCapture(e.pointerId);
  };
  return (
    <svg
      ref={svg}
      className={css.editMap}
      viewBox="-3 -44 106 88"
      data-testid="editor-map"
      onPointerMove={(e) => {
        if (!drag.current || !svg.current) return;
        const p = toSim(svg.current, e);
        onMove(drag.current.id, drag.current.k, r1(p.x), r1(p.y));
      }}
      onPointerUp={() => { drag.current = null; }}
      onPointerDown={(e) => {
        if (!adding || !svg.current) return;
        const p = toSim(svg.current, e);
        onAdd(r1(p.x), r1(p.y));
      }}
    >
      <Rink />
      {play.skaters.map((s, i) => {
        const att = s.team === 'att';
        const color = att ? '#b3263a' : '#5b6b7c';
        const on = s.id === sel;
        return (
          <g key={s.id} opacity={sel && !on ? 0.55 : 1}>
            {cp && <polyline points={trackLine(i)} fill="none" stroke={color} strokeWidth={0.35} />}
            {s.path.length > 1 && <polyline points={s.path.map((w) => `${w.x},${-w.y}`).join(' ')} fill="none" stroke={color} strokeWidth={0.3} strokeDasharray="1 1" />}
          </g>
        );
      })}
      {cp && <polyline points={puckLine()} fill="none" stroke="#111" strokeWidth={0.3} strokeDasharray="0.6 0.6" />}
      {cp && (
        <g>
          <line x1={cp.release.x} y1={-cp.release.y} x2={RINK.goalLineX} y2={0} stroke="#e0a400" strokeWidth={0.35} />
          <path d={`M ${cp.release.x - 1} ${-cp.release.y - 1} l 2 2 m 0 -2 l -2 2`} stroke="#e0a400" strokeWidth={0.6} />
        </g>
      )}
      {cp && play.skaters.map((s, i) => {
        const o = (tick * cp.n + i) * 4;
        const x = cp.track[o]!, y = cp.track[o + 1]!;
        return (
          <g key={s.id} onPointerDown={(e) => { e.stopPropagation(); onSelect(s.id); }} style={{ cursor: 'pointer' }}>
            <circle cx={x} cy={-y} r={1.7} fill={s.team === 'att' ? '#b3263a' : '#fff'} stroke="#1b2633" strokeWidth={s.id === sel ? 0.6 : 0.25} />
            <text x={x} y={-y + 0.8} fontSize={2} textAnchor="middle" fill={s.team === 'att' ? '#fff' : '#1b2633'}>{s.id}</text>
          </g>
        );
      })}
      {cp && <circle cx={cp.puck[tick * 2]!} cy={-cp.puck[tick * 2 + 1]!} r={0.6} fill="#000" />}
      {/* Waypoint handles on top so they can always be grabbed. */}
      {play.skaters.map((s) => {
        const color = s.team === 'att' ? '#b3263a' : '#5b6b7c';
        const on = s.id === sel;
        return (
          <g key={s.id} opacity={sel && !on ? 0.55 : 1}>
            {s.path.map((w, k) => (
              <g key={k}>
                <circle
                  cx={w.x} cy={-w.y} r={on ? 1.3 : 0.9}
                  fill={on ? '#fff' : color} stroke={color} strokeWidth={0.4}
                  style={{ cursor: 'grab' }}
                  data-testid={`wp-${s.id}-${k}`}
                  onPointerDown={(e) => down(e, s.id, k)}
                />
                {on && <text x={w.x + 1.6} y={-w.y - 1.2} fontSize={2.2} fill="#1b2633">{w.t.toFixed(1)}s</text>}
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

const EVENT_LABEL: Record<PlayEvent['kind'], string> = { pass: 'Pass', deke: 'Deke', fake: 'Fake', shot: 'Shot' };

function Timeline({ play, end, scrub, setScrub, onTime }: { play: Play; end: number; scrub: number; setScrub: (t: number) => void; onTime: (i: number, t: number) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const at = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(end, ((clientX - r.left) / r.width) * end));
  };
  return (
    <div className={css.timeline}>
      <div
        ref={bar}
        className={css.tlBar}
        data-testid="timeline"
        onPointerDown={(e) => setScrub(r2(at(e.clientX)))}
        onPointerMove={(e) => { if (drag.current !== null) onTime(drag.current, r2(at(e.clientX))); }}
        onPointerUp={() => { drag.current = null; }}
      >
        <div className={css.tlScrub} style={{ left: `${(scrub / end) * 100}%` }} />
        {play.events.map((ev, i) => (
          <div
            key={i}
            className={ev.kind === 'shot' ? css.tlShot : css.tlEvent}
            style={{ left: `${(ev.t / end) * 100}%` }}
            title={`${EVENT_LABEL[ev.kind]} at ${ev.t.toFixed(2)} s (drag to move)`}
            onPointerDown={(e) => { e.stopPropagation(); drag.current = i; bar.current?.setPointerCapture(e.pointerId); }}
          >
            {EVENT_LABEL[ev.kind][0]}
          </div>
        ))}
      </div>
      <div className={css.tlScale}><span>0 s</span><span>{end.toFixed(1)} s</span></div>
    </div>
  );
}

function num(v: string, fallback: number): number {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

export function Editor() {
  const stored = useStore((s) => s.play);
  const set = useStore((s) => s.set);
  const play = stored ?? PLAY_PRESETS.twoOnOne;
  const [sel, setSel] = useState<string | null>(play.skaters[0]?.id ?? null);
  const [scrub, setScrub] = useState(0);
  const [seed, setSeed] = useState(1);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [saved, setSaved] = useState(() => loadSaved());
  const [text, setText] = useState('');
  const imported = useStore((s) => s.imported.length);

  const checked = useMemo(() => validatePlay(play), [play]);
  const cp = useMemo(() => (typeof checked === 'string' ? null : compilePlay(DEFAULT_CONFIG, checked, createRng(seed), null)), [checked, seed]);
  const error = typeof checked === 'string' ? checked : null;

  const update = (fn: (p: Play) => void) => {
    const next = structuredClone(play);
    fn(next);
    set({ play: next });
    setLink(null);
  };
  const replace = (p: Play | null, why?: string) => {
    if (!p) { setMsg(why ?? 'Not possible'); return; }
    set({ play: p });
    setMsg(null);
    setLink(null);
  };

  /** Add a skater and select it. */
  const add = (team: 'att' | 'def') => {
    const p = addSkater(play, team);
    replace(p, 'At most 10 skaters.');
    if (p) setSel(p.skaters[p.skaters.length - 1]!.id);
  };

  const touch = useTouchActive();
  const go = () => {
    const err = playFromEditor();
    if (err) setMsg(`Can't play this yet: ${err}`);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const skater = play.skaters.find((s) => s.id === sel) ?? null;
  const si = skater ? play.skaters.indexOf(skater) : -1;
  const shotIdx = play.events.findIndex((e) => e.kind === 'shot');
  const shot = play.events[shotIdx] as Extract<PlayEvent, { kind: 'shot' }> | undefined;
  const attackers = play.skaters.filter((s) => s.team === 'att').map((s) => s.id);
  const end = Math.max(2, ...play.skaters.flatMap((s) => s.path.map((w) => w.t)), ...play.events.map((e) => e.t)) + 0.5;

  const shareHash = () => {
    const st = useStore.getState();
    return encodeShare({
      play,
      shot: {
        shotType: st.setup.shotType === 'auto' ? null : st.setup.shotType,
        speedMph: st.setup.speedMph,
        target: st.setup.target,
        puckMotion: st.setup.puckMotion === 'auto' ? null : st.setup.puckMotion,
      },
      seed,
    });
  };

  const copyText = (text: string, ok: string, fail: string) => {
    setLink(text);
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).then(() => setMsg(ok), () => setMsg(fail));
    else setMsg(fail);
  };

  const share = () => copyText(`${location.origin}${location.pathname}#${shareHash()}`, 'Link copied.', 'Copy the link below.');

  const embed = () => copyText(embedSnippet(`${location.origin}${location.pathname}?embed=1#${shareHash()}`), 'Embed code copied.', 'Copy the embed code below.');

  return (
    <div className={css.editor} data-testid="editor">
      <div className={css.editMain}>
        <div className={css.editTop}>
          <input className={css.editName} value={play.name} aria-label="Play name" maxLength={60} onChange={(e) => update((p) => { p.name = e.target.value; })} />
          <select
            aria-label="Template"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'blank') replace(blankPlay());
              else if (v.startsWith('preset:')) replace(structuredClone(PLAY_PRESETS[v.slice(7) as keyof typeof PLAY_PRESETS]));
              else if (v.startsWith('saved:')) replace(structuredClone(saved.find((s) => s.name === v.slice(6)) ?? null));
              setSel(null); setScrub(0);
            }}
          >
            <option value="">Load…</option>
            <option value="blank">Blank play</option>
            <optgroup label="Templates">
              {PLAY_PRESET_IDS.map((id) => <option key={id} value={`preset:${id}`}>{PLAY_PRESETS[id].name}</option>)}
            </optgroup>
            {saved.length > 0 && (
              <optgroup label="Saved on this device">
                {saved.map((s) => <option key={s.name} value={`saved:${s.name}`}>{s.name}</option>)}
              </optgroup>
            )}
          </select>
        </div>
        <RinkMap
          play={play} cp={cp} scrub={scrub} sel={sel} adding={adding && !!skater}
          onSelect={(id) => setSel(id)}
          onMove={(id, k, x, y) => update((p) => { const w = p.skaters.find((s) => s.id === id)!.path[k]!; w.x = x; w.y = y; })}
          onAdd={(x, y) => update((p) => {
            const path = p.skaters[si]!.path;
            const last = path[path.length - 1]!;
            path.push({ x, y, t: r1(last.t + Math.max(0.2, Math.hypot(x - last.x, y - last.y) / SKATE_FPS)) });
          })}
        />
        <Timeline
          play={play} end={end} scrub={scrub} setScrub={setScrub}
          onTime={(i, t) => update((p) => { p.events[i]!.t = t; })}
        />
        <input type="range" min={0} max={end} step={0.05} value={scrub} onChange={(e) => setScrub(Number(e.target.value))} aria-label="Preview time" className={css.editScrub} />
        <p className={css.note}>
          Drag dots to move waypoints. Red: attackers, white: defenders, X: where the shot is taken. Lines show where each skater actually goes (defender jobs included).
          {cp && ` Preview (seed ${seed}): ${cp.passed === null ? '' : cp.passed ? 'passes · ' : 'shoots · '}${cp.oneTimer ? 'one-timer · ' : ''}${cp.ids[cp.shooter]} shoots at ${(cp.releaseTick / TICK_HZ).toFixed(2)} s.`}
        </p>
        {error && <p className={css.editError} role="alert">Problem: {error}</p>}
        {msg && <p className={css.note} role="status">{msg}</p>}
        {link && <input className={css.editLink} readOnly value={link} aria-label="Share link" onFocus={(e) => e.target.select()} />}
      </div>

      <div className={css.editSide}>
        <div className={css.btnRow}>
          <button type="button" className={css.primary} onClick={go} disabled={!!error}>Play it{touch ? '' : ' (Ctrl+Enter)'}</button>
        </div>
        <div className={css.btnRow}>
          <button type="button" className={css.small} onClick={() => replace(remixPlay(play, Math.random))}>Remix</button>
          <button type="button" className={css.small} onClick={() => replace(mirrorPlay(play))}>Mirror</button>
          <button type="button" className={css.small} onClick={() => setSeed((s) => s + 1)}>Preview another</button>
          <button type="button" className={css.small} onClick={share} disabled={!!error}>Copy link</button>
          <button type="button" className={css.small} onClick={embed} disabled={!!error}>Copy embed</button>
          <button type="button" className={css.small} onClick={() => { if (savePlay(play)) { setSaved(loadSaved()); setMsg(`Saved "${play.name}" on this device.`); } else setMsg('Could not save (storage full or blocked).'); }} disabled={!!error}>Save</button>
          {saved.some((s) => s.name === play.name) && <button type="button" className={css.small} onClick={() => { deleteSaved(play.name); setSaved(loadSaved()); }}>Delete saved</button>}
          <button type="button" className={css.small} onClick={toMenu}>Menu</button>
        </div>

        <h3>Describe a play</h3>
        <form
          className={css.btnRow}
          onSubmit={(e) => {
            e.preventDefault();
            const r = parsePlayText(text);
            if (typeof r === 'string') { setMsg(r); return; }
            useStore.getState().setSetup({ shotType: r.shot.shotType ?? 'auto', speedMph: r.shot.speedMph, target: r.shot.target, puckMotion: r.shot.puckMotion ?? 'auto' });
            replace(r.play);
            setSel(null); setScrub(0);
            setMsg(`Built: ${r.understood.join(', ')}.`);
          }}
        >
          <input className={css.editText} value={text} onChange={(e) => setText(e.target.value)} maxLength={200} aria-label="Describe a play" placeholder="e.g. 2-on-1, snap shot glove high" />
          <button type="submit" className={css.small}>Build</button>
        </form>
        <p className={css.note}>Keywords, not full language: play names (2-on-1, power play, cross-ice, wraparound, scramble, shootout), places (slot, point, left/right circle), shot types, targets (glove high, five-hole…), mph, one-timer, deke, fake, screen, blocked, knuckle. Left and right are the shooter's.</p>

        <h3>Import shot locations</h3>
        <label className={css.small}>
          Import shots (CSV or JSON)
          <input
            type="file" accept=".csv,.json,text/csv,application/json" aria-label="Import shots" className={css.hiddenFile}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (f.size > 1_000_000) { setMsg('That file is larger than 1 MB.'); return; }
              const r = parseShots(await f.text());
              if (typeof r === 'string') { setMsg(`Couldn't import: ${r}.`); return; }
              set({ imported: r.shots });
              setMsg(`Imported ${r.shots.length} shot${r.shots.length === 1 ? '' : 's'}${r.skipped ? ` (${r.skipped} row${r.skipped === 1 ? '' : 's'} skipped)` : ''}.`);
            }}
          />
        </label>
        {imported > 0 && (
          <div className={css.btnRow}>
            <span className={css.note}>{imported} imported shots.</span>
            <button type="button" className={css.small} onClick={() => { useStore.getState().setSettings({ mode: 'imported' }); nextShot(true); }}>Face them</button>
            <button type="button" className={css.small} onClick={() => set({ imported: [] })}>Clear</button>
          </div>
        )}
        <p className={css.note}>Columns: x, y (feet from center ice; either end), optional type (wrist, snap, slap, backhand) and mph. Each shot is taken from its spot by a shooter skating in. Video clips can't be read.</p>

        <h3>Skaters</h3>
        <div className={css.btnRow}>
          {play.skaters.map((s) => (
            <button key={s.id} type="button" className={s.id === sel ? css.chipOn : css.chip} onClick={() => setSel(s.id)}>
              {s.id}{s.id === play.carrier ? ' ●' : ''}
            </button>
          ))}
        </div>
        <div className={css.btnRow}>
          <button type="button" className={css.small} onClick={() => add('att')}>+ Attacker</button>
          <button type="button" className={css.small} onClick={() => add('def')}>+ Defender</button>
          {skater && <button type="button" className={css.small} onClick={() => { replace(removeSkater(play, skater.id), 'A play needs an attacker.'); setSel(null); }}>Remove {skater.id}</button>}
        </div>
        <label className={css.field}>
          <span className={css.label}>Puck starts with</span>
          <select value={play.carrier} aria-label="Puck starts with" onChange={(e) => update((p) => { p.carrier = e.target.value; })}>
            {attackers.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>

        {skater && (
          <div className={css.editSection} data-testid="skater-panel">
            <div className={css.btnRow}>
              <select value={skater.hand ?? 'auto'} aria-label="Shoots" onChange={(e) => update((p) => { p.skaters[si]!.hand = e.target.value === 'auto' ? null : (e.target.value as 'L' | 'R'); })}>
                <option value="auto">Shoots: random</option>
                <option value="L">Shoots left</option>
                <option value="R">Shoots right</option>
              </select>
              {skater.team === 'def' ? (
                <select value={skater.job ?? 'path'} aria-label="Defender job" onChange={(e) => update((p) => { p.skaters[si]!.job = e.target.value as DefenderJob; })}>
                  {DEFENDER_JOBS.map((j) => <option key={j} value={j}>{JOB_LABEL[j]}</option>)}
                </select>
              ) : (
                <label className={css.check}>
                  <input type="checkbox" checked={skater.rebound === true} onChange={(e) => update((p) => { p.skaters[si]!.rebound = e.target.checked; })} />
                  Shoots rebounds
                </label>
              )}
            </div>
            <label className={css.check}>
              <input type="checkbox" checked={adding} onChange={(e) => setAdding(e.target.checked)} />
              Click the ice to add waypoints to {skater.id}
            </label>
            <table className={css.wpTable}>
              <thead><tr><th>x</th><th>y</th><th>time (s)</th><th /></tr></thead>
              <tbody>
                {skater.path.map((w, k) => (
                  <tr key={k}>
                    <td><input type="number" step={0.5} value={w.x} aria-label={`Waypoint ${k + 1} x`} onChange={(e) => update((p) => { p.skaters[si]!.path[k]!.x = num(e.target.value, w.x); })} /></td>
                    <td><input type="number" step={0.5} value={w.y} aria-label={`Waypoint ${k + 1} y`} onChange={(e) => update((p) => { p.skaters[si]!.path[k]!.y = num(e.target.value, w.y); })} /></td>
                    <td><input type="number" step={0.1} min={0} value={w.t} aria-label={`Waypoint ${k + 1} time`} onChange={(e) => update((p) => { p.skaters[si]!.path[k]!.t = Math.max(0, num(e.target.value, w.t)); })} /></td>
                    <td>{skater.path.length > 1 && <button type="button" className={css.small} aria-label={`Remove waypoint ${k + 1}`} onClick={() => update((p) => { p.skaters[si]!.path.splice(k, 1); })}>×</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {skater.team === 'def' && (skater.job ?? 'path') !== 'path' && <p className={css.note}>With a job, the defender starts at its first waypoint and skates to its spot.</p>}
          </div>
        )}

        <h3>Timeline</h3>
        {play.events.map((ev, i) => (
          <div key={i} className={css.evRow} data-testid={`event-${i}`}>
            <span className={css.evKind}>{EVENT_LABEL[ev.kind]}</span>
            <input type="number" step={0.05} min={0} value={ev.t} aria-label={`${EVENT_LABEL[ev.kind]} time`} onChange={(e) => update((p) => { p.events[i]!.t = Math.max(0, num(e.target.value, ev.t)); })} />
            {ev.kind === 'pass' && (
              <>
                <select value={ev.from} aria-label="Pass from" onChange={(e) => update((p) => { (p.events[i] as typeof ev).from = e.target.value; })}>{attackers.map((id) => <option key={id}>{id}</option>)}</select>
                <span>to</span>
                <select value={ev.to} aria-label="Pass to" onChange={(e) => update((p) => { (p.events[i] as typeof ev).to = e.target.value; })}>{attackers.map((id) => <option key={id}>{id}</option>)}</select>
              </>
            )}
            {(ev.kind === 'deke' || ev.kind === 'fake' || ev.kind === 'shot') && (
              <select value={ev.by} aria-label={`${EVENT_LABEL[ev.kind]} by`} onChange={(e) => update((p) => { (p.events[i] as typeof ev).by = e.target.value; })}>{attackers.map((id) => <option key={id}>{id}</option>)}</select>
            )}
            {ev.kind === 'deke' && (
              <input type="number" step={0.5} min={-8} max={8} value={ev.dy} aria-label="Deke distance" title="ft across the ice" onChange={(e) => update((p) => { (p.events[i] as typeof ev).dy = Math.max(-8, Math.min(8, num(e.target.value, ev.dy))); })} />
            )}
            {(ev.kind === 'deke' || ev.kind === 'fake') && (
              <input type="number" step={0.1} min={0} max={1} value={ev.chance ?? 1} aria-label="Chance" title="chance it happens (0-1)" onChange={(e) => update((p) => { (p.events[i] as typeof ev).chance = Math.max(0, Math.min(1, num(e.target.value, 1))); })} />
            )}
            {ev.kind !== 'shot' && <button type="button" className={css.small} aria-label={`Remove ${EVENT_LABEL[ev.kind]}`} onClick={() => update((p) => { p.events.splice(i, 1); })}>×</button>}
          </div>
        ))}
        <div className={css.btnRow}>
          {(['pass', 'deke', 'fake'] as const).map((k) => (
            <button
              key={k} type="button" className={css.small}
              onClick={() => update((p) => {
                const by = shot?.by ?? p.carrier;
                const t = r2(Math.max(0, (shot?.t ?? 1) - 0.5));
                const other = attackers.find((id) => id !== p.carrier) ?? p.carrier;
                p.events.splice(shotIdx < 0 ? p.events.length : shotIdx, 0,
                  k === 'pass' ? { kind: 'pass', t, from: p.carrier, to: other } : k === 'deke' ? { kind: 'deke', t, by, dy: 3, chance: 1 } : { kind: 'fake', t, by, chance: 1 });
              })}
            >
              + {EVENT_LABEL[k]}
            </button>
          ))}
        </div>
        {shot && (
          <div className={css.editSection}>
            <label className={css.field}>
              <span className={css.label}>Pass-or-shoot: may pass to</span>
              <select value={shot.passTo ?? ''} aria-label="May pass to" onChange={(e) => update((p) => { (p.events[shotIdx] as typeof shot).passTo = e.target.value || null; })}>
                <option value="">Nobody (always shoots)</option>
                {attackers.filter((id) => id !== shot.by).map((id) => <option key={id} value={id}>{id}</option>)}
              </select>
            </label>
            {shot.passTo && (
              <label className={css.field}>
                <span className={css.label}>Pass chance {Math.round((shot.passChance ?? 0.5) * 100)}% (less if a defender covers the lane)</span>
                <input type="range" min={0} max={1} step={0.05} value={shot.passChance ?? 0.5} aria-label="Pass chance" onChange={(e) => update((p) => { (p.events[shotIdx] as typeof shot).passChance = Number(e.target.value); })} />
              </label>
            )}
          </div>
        )}

        <h3>Shooter</h3>
        <label className={css.field}>
          <span className={css.label}>Skill {play.shooter.skill} of 5</span>
          <input type="range" min={1} max={5} step={1} value={play.shooter.skill} aria-label="Shooter skill" onChange={(e) => update((p) => { p.shooter.skill = Number(e.target.value); })} />
        </label>
        <label className={css.field}>
          <span className={css.label}>Likes to shoot</span>
          <select value={play.shooter.tendency} aria-label="Shooter tendency" onChange={(e) => update((p) => { p.shooter.tendency = e.target.value as Tendency; })}>
            {TENDENCIES.map((t) => <option key={t} value={t}>{TEND_LABEL[t]}</option>)}
          </select>
        </label>
        <p className={css.note}>Shot type, speed, a fixed target and puck motion come from Shot setup.</p>

        <h3>Randomize each shot</h3>
        <label className={css.field}>
          <span className={css.label}>Positions ± {play.random.pos} ft</span>
          <input type="range" min={0} max={6} step={0.5} value={play.random.pos} aria-label="Position range" onChange={(e) => update((p) => { p.random.pos = Number(e.target.value); })} />
        </label>
        <label className={css.field}>
          <span className={css.label}>Timing ± {play.random.time} s</span>
          <input type="range" min={0} max={1} step={0.05} value={play.random.time} aria-label="Timing range" onChange={(e) => update((p) => { p.random.time = Number(e.target.value); })} />
        </label>
      </div>
    </div>
  );
}
