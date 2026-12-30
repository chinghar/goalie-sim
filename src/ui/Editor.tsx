import { useEffect, useMemo, useRef, useState, type InputHTMLAttributes, type PointerEvent as RPointerEvent } from 'react';
import { DEFAULT_CONFIG, NET, RINK, TICK_HZ } from '../sim/config';
import { compilePlay, DEFENDER_JOBS, TENDENCIES, validatePlay, type CompiledPlay, type DefenderJob, type Play, type PlayEvent, type Tendency } from '../sim/play';
import { PLAY_PRESET_IDS, PLAY_PRESETS } from '../sim/plays';
import { createRng } from '../sim/rng';
import { nextShot, playFromEditor, toMenu } from './actions';
import { parseShots } from './importShots';
import { parsePlayText } from './textPlay';
import css from './app.module.css';
import { addSkater, blankPlay, deleteSaved, embedSnippet, encodeShare, loadSaved, mirrorPlay, nearestGrab, pushStep, remixPlay, removeSkater, savePlay, type PlayHistory, type PlayStep } from './playEdit';
import { useStore } from './store';
import { useTouchActive } from './TouchControls';

const JOB_LABEL: Record<DefenderJob, string> = { path: 'Follow path', block: 'Block the shot', lane: 'Cover the passing lane', netFront: 'Stand in front of the net' };
const TEND_LABEL: Record<Tendency, string> = { mixed: 'Anywhere', gloveHigh: 'Glove high', blockerHigh: 'Blocker high', low: 'Low corners', fiveHole: 'Five-hole', farSide: 'Far side' };
const SELECTED = '#ffb02e'; // the selected skater's ring and path
const SKATE_FPS = 20; // default skating speed for new waypoints
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 20) / 20;

/** Sim point from a pointer event on the map (svg y is -sim y, so +y is up: the goalie's right). */
function toSim(svg: SVGSVGElement, e: { clientX: number; clientY: number }): { x: number; y: number } {
  const pt = svg.createSVGPoint();
  pt.x = e.clientX; pt.y = e.clientY;
  const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
  return { x: p.x, y: -p.y };
}
const onIce = (x: number, y: number) => [r1(Math.max(-1, Math.min(99, x))), r1(Math.max(-41, Math.min(41, y)))] as const;

function Rink() {
  const gy = 14.5 + Math.sqrt(28 * 28 - (RINK.goalLineX - 72) ** 2);
  return (
    <g>
      {/* The rest of the rink, dimmed: only this end takes a play. */}
      <g opacity={0.28}>
        <rect x={-120} y={-42.5} width={118} height={85} fill="#eef3f8" />
        <circle cx={0} cy={0} r={15} fill="none" stroke="#2a62c9" strokeWidth={0.25} />
        <line x1={-RINK.blueLineX} y1={-42.5} x2={-RINK.blueLineX} y2={42.5} stroke="#2a62c9" strokeWidth={1} />
      </g>
      <path d="M -2 -42.5 L 72 -42.5 A 28 28 0 0 1 100 -14.5 L 100 14.5 A 28 28 0 0 1 72 42.5 L -2 42.5 Z" fill="#eef3f8" stroke="#4a5a6c" strokeWidth={0.6} />
      <line x1={0} y1={-42.5} x2={0} y2={42.5} stroke="#c8293e" strokeWidth={1} />
      <line x1={RINK.blueLineX} y1={-42.5} x2={RINK.blueLineX} y2={42.5} stroke="#2a62c9" strokeWidth={1} />
      <line x1={RINK.goalLineX} y1={-gy} x2={RINK.goalLineX} y2={gy} stroke="#c8293e" strokeWidth={0.25} />
      <path d="M 0 -15 A 15 15 0 0 1 0 15" fill="none" stroke="#2a62c9" strokeWidth={0.25} />
      {[-22, 22].map((y) => <circle key={y} cx={20} cy={y} r={0.9} fill="#c8293e" />)}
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
  touch: boolean;
  onSelect: (id: string) => void;
  onMove: (id: string, k: number, x: number, y: number) => void;
  onAdd: (x: number, y: number) => void;
}

function RinkMap({ play, cp, scrub, sel, adding, touch, onSelect, onMove, onAdd }: MapProps) {
  const svg = useRef<SVGSVGElement>(null);
  /** The waypoint held, how far off its middle it was taken, and where the pointer went down. */
  const drag = useRef<{ id: string; k: number; dx: number; dy: number; px: number; py: number; moved: boolean } | null>(null);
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
    if (k < 0 || !svg.current) return;
    const w = play.skaters.find((s) => s.id === id)!.path[k]!, p = toSim(svg.current, e);
    drag.current = { id, k, dx: w.x - p.x, dy: w.y - p.y, px: e.clientX, py: e.clientY, moved: false };
    svg.current.setPointerCapture(e.pointerId);
  };
  /** A finger is wider than the dots, so it takes the nearest one. */
  const finger = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== 'touch') return;
    const p = toSim(e.currentTarget, e);
    const grabs = play.skaters.flatMap((s, i) => {
      const o = (tick * (cp?.n ?? 0) + i) * 4;
      return [...s.path.map((w, k) => ({ id: s.id, k, x: w.x, y: w.y })), ...(cp ? [{ id: s.id, k: -1, x: cp.track[o]!, y: cp.track[o + 1]! }] : [])];
    });
    const g = nearestGrab(grabs, p.x, p.y, (adding ? 10 : 24) / e.currentTarget.getScreenCTM()!.a, sel);
    if (g) down(e, g.id, g.k);
  };
  return (
    <svg
      ref={svg}
      className={css.editMap}
      viewBox="-3 -44 106 88"
      preserveAspectRatio="xMaxYMid meet"
      data-testid="editor-map"
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !svg.current) return;
        d.moved ||= Math.hypot(e.clientX - d.px, e.clientY - d.py) > 3; // a tap only selects
        if (!d.moved) return;
        const p = toSim(svg.current, e);
        onMove(d.id, d.k, ...onIce(p.x + d.dx, p.y + d.dy));
      }}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      onPointerDownCapture={finger}
      onPointerDown={(e) => {
        if (!adding || !svg.current) return;
        const p = toSim(svg.current, e);
        onAdd(...onIce(p.x, p.y));
      }}
    >
      <Rink />
      {play.skaters.map((s, i) => {
        const att = s.team === 'att';
        const color = att ? '#b3263a' : '#5b6b7c';
        const on = s.id === sel;
        return (
          <g key={s.id} opacity={sel && !on ? 0.45 : 1}>
            {on && cp && <polyline points={trackLine(i)} fill="none" stroke={SELECTED} strokeWidth={1.5} strokeLinecap="round" />}
            {cp && <polyline points={trackLine(i)} fill="none" stroke={color} strokeWidth={0.4} />}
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
            {s.id === sel && <circle cx={x} cy={-y} r={3.3} fill={SELECTED} stroke="#1b2633" strokeWidth={0.3} pointerEvents="none" />}
            <circle cx={x} cy={-y} r={2.3} fill={s.team === 'att' ? '#b3263a' : '#fff'} stroke="#1b2633" strokeWidth={0.3} />
            <text x={x} y={-y + 0.85} fontSize={2.4} fontWeight={700} textAnchor="middle" fill={s.team === 'att' ? '#fff' : '#1b2633'}>{s.id}</text>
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
                  cx={w.x} cy={-w.y} r={(on ? 1.3 : 0.9) * (touch ? 1.5 : 1)}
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

/** A number box you can empty and type a minus sign into: the play changes only when the text is a number. */
function NumBox({ value, onNumber, min = -Infinity, max = Infinity, ...rest }: { value: number; onNumber: (v: number) => void; min?: number; max?: number } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'min' | 'max'>) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number" value={draft ?? value} min={min} max={max} {...rest}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number.parseFloat(e.target.value);
        if (Number.isFinite(n)) onNumber(Math.max(min, Math.min(max, n)));
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

export function Editor() {
  const stored = useStore((s) => s.play);
  const set = useStore((s) => s.set);
  const play = stored ?? PLAY_PRESETS.twoOnOne;
  const history = useStore((s) => s.playHistory);
  const [picked, setSel] = useState<string | null>(null);
  const [scrub, setScrub] = useState(0);
  /** Where the moving preview started, or null while it stands still. */
  const [watch, setWatch] = useState<number | null>(null);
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

  /** A drag, a slide or typing in one box is one undo step; the next press or change of focus starts another. */
  const live = useRef(false);
  const commit = (next: Play, step: PlayStep = { play }) => {
    set({ play: next, playHistory: pushStep(history, step) });
    setMsg(null);
    setLink(null);
  };
  const update = (fn: (p: Play) => void) => {
    const next = structuredClone(play);
    fn(next);
    live.current = false;
    commit(next);
  };
  const updateLive = (fn: (p: Play) => void) => {
    const next = structuredClone(play);
    fn(next);
    if (live.current) set({ play: next });
    else commit(next);
    live.current = true;
  };
  const replace = (p: Play | null, why?: string) => {
    if (!p) { setMsg(why ?? 'Not possible'); return; }
    live.current = false;
    commit(p);
  };
  const travel = (from: 'past' | 'future') => {
    const step = history[from].at(-1);
    if (!step) return;
    const to = from === 'past' ? 'future' : 'past';
    const now: PlayStep = step.setup ? { play, setup: useStore.getState().setup } : { play };
    const rest = { [from]: history[from].slice(0, -1), [to]: [...history[to], now] } as unknown as PlayHistory;
    set({ play: step.play, playHistory: rest, ...(step.setup && { setup: step.setup }) });
    live.current = false;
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
      if (e.code === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); return; }
      const redo = (e.code === 'KeyZ' && e.shiftKey) || e.code === 'KeyY';
      if (!(e.ctrlKey || e.metaKey) || (e.code !== 'KeyZ' && !redo)) return;
      if (e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'checkbox') return; // text boxes have their own undo
      e.preventDefault();
      travel(redo ? 'future' : 'past');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const skater = play.skaters.find((s) => s.id === picked) ?? play.skaters[0]!;
  const sel = skater.id;
  const si = play.skaters.indexOf(skater);
  const shotIdx = play.events.findIndex((e) => e.kind === 'shot');
  const shot = play.events[shotIdx] as Extract<PlayEvent, { kind: 'shot' }> | undefined;
  const attackers = play.skaters.filter((s) => s.team === 'att').map((s) => s.id);
  const end = Math.max(2, ...play.skaters.flatMap((s) => s.path.map((w) => w.t)), ...play.events.map((e) => e.t)) + 0.5;

  const stopAt = cp ? cp.releaseTick / TICK_HZ : 0;
  useEffect(() => {
    if (watch === null) return;
    let id = 0, t = watch, last = performance.now();
    const step = (now: number) => {
      t = Math.min(stopAt, t + Math.max(0, now - last) / 1000);
      last = now;
      setScrub(t);
      if (t < stopAt) id = requestAnimationFrame(step);
      else setWatch(null);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [watch, stopAt]);
  const scrubTo = (t: number) => { setWatch(null); setScrub(t); };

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
    <div className={css.editor} data-testid="editor" onPointerDownCapture={() => { live.current = false; }} onBlurCapture={() => { live.current = false; }}>
      <div className={css.editMain}>
        <div className={css.editTop}>
          <input className={css.editName} value={play.name} aria-label="Play name" maxLength={60} onChange={(e) => updateLive((p) => { p.name = e.target.value; })} />
          <select
            aria-label="Template"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'blank') replace(blankPlay());
              else if (v.startsWith('preset:')) replace(structuredClone(PLAY_PRESETS[v.slice(7) as keyof typeof PLAY_PRESETS]));
              else if (v.startsWith('saved:')) replace(structuredClone(saved.find((s) => s.name === v.slice(6)) ?? null));
              setSel(null); scrubTo(0);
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
          <button type="button" className={css.small} disabled={history.past.length === 0} onClick={() => travel('past')}>Undo</button>
          <button type="button" className={css.small} disabled={history.future.length === 0} onClick={() => travel('future')}>Redo</button>
        </div>
        <RinkMap
          play={play} cp={cp} scrub={scrub} sel={sel} adding={adding} touch={touch}
          onSelect={(id) => setSel(id)}
          onMove={(id, k, x, y) => updateLive((p) => { const w = p.skaters.find((s) => s.id === id)!.path[k]!; w.x = x; w.y = y; })}
          onAdd={(x, y) => update((p) => {
            const path = p.skaters[si]!.path;
            const last = path[path.length - 1]!;
            path.push({ x, y, t: r1(last.t + Math.max(0.2, Math.hypot(x - last.x, y - last.y) / SKATE_FPS)) });
          })}
        />
        <Timeline
          play={play} end={end} scrub={scrub} setScrub={scrubTo}
          onTime={(i, t) => updateLive((p) => { p.events[i]!.t = t; })}
        />
        <div className={css.btnRow}>
          <button type="button" className={css.small} disabled={!cp} onClick={() => setWatch(watch !== null ? null : scrub >= stopAt - 0.01 ? 0 : scrub)}>{watch !== null ? 'Stop' : 'Watch the play'}</button>
          <input type="range" min={0} max={end} step={0.05} value={scrub} onChange={(e) => scrubTo(Number(e.target.value))} aria-label="Preview time" className={css.editScrub} />
          <button type="button" className={css.small} onClick={() => setSeed((s) => s + 1)}>Preview another</button>
        </div>
        <p className={css.note}>
          Drag dots to move waypoints. Red: attackers, white: defenders, X: where the shot is taken. Lines show where each skater actually goes (defender jobs included).
          {cp && ` Preview (seed ${seed}): ${cp.passed === null ? '' : cp.passed ? 'passes · ' : 'shoots · '}${cp.oneTimer ? 'one-timer · ' : ''}${cp.ids[cp.shooter]} shoots at ${(cp.releaseTick / TICK_HZ).toFixed(2)} s.`}
        </p>
        {(error || msg || link) && (
          <div className={css.editMsg}>
            {error && <p className={css.editError} role="alert">Problem: {error}</p>}
            {msg && <p role="status">{msg}</p>}
            {link && <input className={css.editLink} readOnly value={link} aria-label="Share link" onFocus={(e) => e.target.select()} />}
            {(msg || link) && <button type="button" className={css.small} aria-label="Close message" onClick={() => { setMsg(null); setLink(null); }}>×</button>}
          </div>
        )}
      </div>

      <div className={css.editSide}>
        <div className={css.editGo}>
          <button type="button" className={css.secondary} onClick={toMenu}>Menu</button>
          <button type="button" className={css.primary} onClick={go} disabled={!!error}>Play it{touch ? '' : <small> (Ctrl+Enter)</small>}</button>
        </div>

        <h3>Describe a play</h3>
        <form
          className={css.btnRow}
          onSubmit={(e) => {
            e.preventDefault();
            const r = parsePlayText(text, useStore.getState().settings.catches);
            if (typeof r === 'string') { setMsg(r); return; }
            const step = { play, setup: useStore.getState().setup };
            useStore.getState().setSetup({ shotType: r.shot.shotType ?? 'auto', speedMph: r.shot.speedMph, target: r.shot.target, puckMotion: r.shot.puckMotion ?? 'auto' });
            live.current = false;
            commit(r.play, step);
            setSel(null); scrubTo(0);
            setMsg(`Built: ${r.understood.join(', ')}.`);
          }}
        >
          <input className={css.editText} value={text} onChange={(e) => setText(e.target.value)} maxLength={200} aria-label="Describe a play" placeholder="e.g. 2-on-1, snap shot glove high" />
          <button type="submit" className={css.small}>Build</button>
        </form>
        <p className={css.note}>Keywords, not full language: play names (2-on-1, power play, cross-ice, wraparound, scramble, shootout), places (slot, point, left/right circle), shot types, targets (glove high, five-hole…), mph, one-timer, deke, fake, screen, blocked, knuckle. Left and right are the shooter's.</p>

        <h3>Skaters</h3>
        <div className={css.btnRow}>
          {play.skaters.map((s) => (
            <button key={s.id} type="button" className={css.chip} aria-pressed={s.id === sel} onClick={() => setSel(s.id)}>
              {s.id}{s.id === play.carrier ? ' ●' : ''}
            </button>
          ))}
        </div>
        <div className={css.btnRow}>
          <button type="button" className={css.small} onClick={() => add('att')}>+ Attacker</button>
          <button type="button" className={css.small} onClick={() => add('def')}>+ Defender</button>
          <button type="button" className={css.small} onClick={() => replace(removeSkater(play, skater.id), 'A play needs an attacker.')}>Remove {skater.id}</button>
        </div>
        <label className={css.field}>
          <span className={css.label}>Puck starts with</span>
          <select value={play.carrier} aria-label="Puck starts with" onChange={(e) => update((p) => { p.carrier = e.target.value; })}>
            {attackers.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>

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
              {touch ? 'Tap' : 'Click'} the ice to add waypoints to {skater.id}
            </label>
            <table className={css.wpTable}>
              <thead><tr><th>x</th><th>y</th><th>time (s)</th><th /></tr></thead>
              <tbody>
                {skater.path.map((w, k) => (
                  <tr key={`${sel}${k}`}>
                    <td><NumBox step={0.5} value={w.x} aria-label={`Waypoint ${k + 1} x`} onNumber={(v) => updateLive((p) => { p.skaters[si]!.path[k]!.x = v; })} /></td>
                    <td><NumBox step={0.5} value={w.y} aria-label={`Waypoint ${k + 1} y`} onNumber={(v) => updateLive((p) => { p.skaters[si]!.path[k]!.y = v; })} /></td>
                    <td><NumBox step={0.1} min={0} value={w.t} aria-label={`Waypoint ${k + 1} time`} onNumber={(v) => updateLive((p) => { p.skaters[si]!.path[k]!.t = v; })} /></td>
                    <td>{skater.path.length > 1 && <button type="button" className={css.small} aria-label={`Remove waypoint ${k + 1}`} onClick={() => update((p) => { p.skaters[si]!.path.splice(k, 1); })}>×</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {skater.team === 'def' && (skater.job ?? 'path') !== 'path' && <p className={css.note}>With a job, the defender starts at its first waypoint and skates to its spot.</p>}
          </div>

        <h3>Timeline</h3>
        {play.events.map((ev, i) => (
          <div key={i} className={css.evRow} data-testid={`event-${i}`}>
            <span className={css.evKind}>{EVENT_LABEL[ev.kind]}</span>
            <NumBox step={0.05} min={0} value={ev.t} aria-label={`${EVENT_LABEL[ev.kind]} time`} onNumber={(v) => updateLive((p) => { p.events[i]!.t = v; })} />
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
              <NumBox step={0.5} min={-8} max={8} value={ev.dy} aria-label="Deke distance" title="ft across the ice" onNumber={(v) => updateLive((p) => { (p.events[i] as typeof ev).dy = v; })} />
            )}
            {(ev.kind === 'deke' || ev.kind === 'fake') && (
              <NumBox step={0.1} min={0} max={1} value={ev.chance ?? 1} aria-label="Chance" title="chance it happens (0-1)" onNumber={(v) => updateLive((p) => { (p.events[i] as typeof ev).chance = v; })} />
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
                <input type="range" min={0} max={1} step={0.05} value={shot.passChance ?? 0.5} aria-label="Pass chance" onChange={(e) => updateLive((p) => { (p.events[shotIdx] as typeof shot).passChance = Number(e.target.value); })} />
              </label>
            )}
          </div>
        )}

        <h3>Shooter</h3>
        <label className={css.field}>
          <span className={css.label}>Skill {play.shooter.skill} of 5</span>
          <input type="range" min={1} max={5} step={1} value={play.shooter.skill} aria-label="Shooter skill" onChange={(e) => updateLive((p) => { p.shooter.skill = Number(e.target.value); })} />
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
          <input type="range" min={0} max={6} step={0.5} value={play.random.pos} aria-label="Position range" onChange={(e) => updateLive((p) => { p.random.pos = Number(e.target.value); })} />
        </label>
        <label className={css.field}>
          <span className={css.label}>Timing ± {play.random.time} s</span>
          <input type="range" min={0} max={1} step={0.05} value={play.random.time} aria-label="Timing range" onChange={(e) => updateLive((p) => { p.random.time = Number(e.target.value); })} />
        </label>

        <h3>Save and share</h3>
        <div className={css.btnRow}>
          <button type="button" className={css.small} onClick={() => { if (savePlay(play)) { setSaved(loadSaved()); setMsg(`Saved "${play.name}" on this device.`); } else setMsg('Could not save (storage full or blocked).'); }} disabled={!!error}>Save</button>
          {saved.some((s) => s.name === play.name) && <button type="button" className={css.small} onClick={() => { deleteSaved(play.name); setSaved(loadSaved()); }}>Delete saved</button>}
          <button type="button" className={css.small} onClick={share} disabled={!!error}>Copy link</button>
          <button type="button" className={css.small} onClick={embed} disabled={!!error}>Copy embed</button>
        </div>

        <h3>Change the whole play</h3>
        <div className={css.btnRow}>
          <button type="button" className={css.small} onClick={() => replace(mirrorPlay(play))}>Mirror</button>
          <button type="button" className={css.small} onClick={() => replace(remixPlay(play, Math.random))}>Remix</button>
        </div>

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
      </div>
    </div>
  );
}
