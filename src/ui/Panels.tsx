import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { DEFAULT_CONFIG, SHOT_TYPES, type ShotType } from '../sim/config';
import { PLAY_PRESET_IDS, PLAY_PRESETS } from '../sim/plays';
import { closePanels, currentScenario, endTutorial, nextShot, toMenu, tutorialGo } from './actions';
import css from './app.module.css';
import { padLabel } from './bindings';
import { useFadeOut } from './exit';
import { NetDiagram } from './NetDiagram';
import { ModeSelect } from './DrillUI';
import { DIFFS, PRESETS, SPEEDS, Segmented } from './Segmented';
import { session } from './session';
import { useStore } from './store';

const GearPanel = lazy(() => import('./GearPanel').then((m) => ({ default: m.GearPanel })));
const ControlsPanel = lazy(() => import('./ControlsPanel').then((m) => ({ default: m.ControlsPanel })));
const ht = () => import('./headTrack');
const COLOR_MODES = [['standard', 'Standard'], ['redGreen', 'Red-green'], ['blueYellow', 'Blue-yellow']] as const;
const ON_OFF = [['on', 'On'], ['off', 'Off']] as const;
const LIVE_CAM = [['crease', 'Behind goalie'], ['firstPerson', 'First person']] as const;
const ARENAS = [['pro', 'Pro'], ['barn', 'Barn'], ['practice', 'Practice'], ['night', 'Night'], ['rotate', 'Rotate']] as const;
const feetInches = (ft: number) => {
  const inches = Math.round(ft * 12);
  return `${Math.floor(inches / 12)}'${inches % 12}"`;
};

function back(): void {
  const st = useStore.getState();
  if (st.screen === 'play') st.set({ panel: 'pause' });
  else {
    st.set({ panel: null });
    session.preview(currentScenario());
  }
}

export function Panels() {
  const panel = useStore((s) => s.panel);
  const ref = useRef<HTMLDivElement>(null);
  useFadeOut(ref);
  // Only the first panel slides in: going from one to another is a plain swap.
  const [first] = useState(panel);
  const [swapped, setSwapped] = useState(false);
  if (!swapped && panel !== first) setSwapped(true);
  // Each panel takes the focus, so Tab starts inside it. On the menu Escape goes back; in play it resumes (input.ts).
  // Layout effects, so both are ready before the panel shows: a plain effect runs later and loses a quick Escape.
  useLayoutEffect(() => { ref.current?.focus({ preventScroll: true }); }, [panel]);
  useLayoutEffect(() => {
    const esc = (e: KeyboardEvent) => {
      const st = useStore.getState();
      if (e.key === 'Escape' && st.screen !== 'play' && !st.rebinding) ref.current?.querySelector<HTMLElement>('[data-back]')?.click();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  return (
    <div ref={ref} tabIndex={-1} className={swapped ? css.swapped : undefined} style={{ outline: 'none' }}>
      {panel === 'pause' && <Pause />}
      {panel === 'settings' && <SettingsPanel />}
      {panel === 'setup' && <SetupPanel />}
      {panel === 'controls' && <Suspense fallback={null}><ControlsPanel /></Suspense>}
      {panel === 'gear' && <Suspense fallback={null}><GearPanel /></Suspense>}
    </div>
  );
}

function Pause() {
  const set = useStore((s) => s.set);
  const locked = useStore((s) => !!(s.game || s.challenge || s.ot || s.tutorialStep !== null));
  const step = useStore((s) => (s.tutorialCard === 'end' ? null : s.tutorialStep));
  return (
    <div className={css.panel} data-testid="pause" role="dialog" aria-label="Paused">
      <h2>Paused</h2>
      <button type="button" className={css.primary} data-primary data-back onClick={closePanels}>Resume</button>
      {step !== null && ( // here too, so a gamepad can reach them
        <>
          {step > 0 && <button type="button" className={css.secondary} onClick={() => tutorialGo(-1)}>Back one step</button>}
          <button type="button" className={css.secondary} onClick={() => tutorialGo(1)}>Skip this step</button>
          <button type="button" className={css.secondary} onClick={() => { closePanels(); endTutorial(); }}>Skip tutorial</button>
        </>
      )}
      {!locked && <button type="button" className={css.secondary} onClick={() => set({ panel: 'setup' })}>Shot setup</button>}
      <button type="button" className={css.secondary} onClick={() => set({ panel: 'settings' })}>Settings</button>
      <button type="button" className={css.secondary} onClick={toMenu}>Main menu</button>
    </div>
  );
}

function SettingsPanel() {
  const s = useStore((st) => st.settings);
  const headTrack = useStore((st) => st.headTrack);
  const headTrackError = useStore((st) => st.headTrackError);
  const setSettings = useStore((st) => st.setSettings);
  const set = useStore((st) => st.set);
  const setA11y = useStore((st) => st.setA11y);
  const { minHeightFt, maxHeightFt } = DEFAULT_CONFIG.goalie;
  return (
    <div className={css.sheet} data-testid="settings">
      <h2>Settings</h2>
      <h3>Goalie and game</h3>
      <div className={css.field}>
        <span className={css.label}>Goalie height: {feetInches(s.heightFt)}</span>
        <input type="range" min={Math.round(minHeightFt * 12)} max={Math.round(maxHeightFt * 12)} step={1}
          value={Math.round(s.heightFt * 12)} onChange={(e) => setSettings({ heightFt: Number(e.target.value) / 12 })} aria-label="Goalie height in inches" />
      </div>
      <div className={css.row}>
        <span className={css.label}>Catching hand</span>
        <Segmented value={s.catches} options={[['L', 'Left'], ['R', 'Right']] as const} onChange={(catches) => setSettings({ catches })} />
      </div>
      <p className={css.note}>Right is full right: glove on your right hand, stick and blocker on your left.</p>
      <div className={css.row}>
        <span className={css.label}>Difficulty</span>
        <Segmented value={s.difficulty} options={DIFFS} onChange={(difficulty) => setSettings({ difficulty })} />
      </div>
      <ModeSelect />
      <div className={css.row}>
        <span className={css.label}>Game speed (slow motion)</span>
        <Segmented value={s.timeScale} options={SPEEDS} onChange={(timeScale) => setSettings({ timeScale })} />
      </div>
      <div className={css.switch}>
        <span className={css.label}>Continuous play</span>
        <Segmented value={s.continuousPlay ? 'on' : 'off'} options={ON_OFF} onChange={(v) => setSettings({ continuousPlay: v === 'on' })} />
      </div>
      <p className={css.note}>On: the players play on after a save or goal. In a full game, play and the clock carry on into the next shot, and Fast forward hurries it. Off: everything stops until you go on to the next shot.</p>
      <p className={css.note}>Height, catching hand, difficulty and mode apply from the next shot.</p>
      <button type="button" className={css.secondary} onClick={() => set({ panel: 'gear' })}>Gear…</button>
      <h3>Picture</h3>
      <div className={css.row}>
        <span className={css.label}>Graphics</span>
        <Segmented value={s.quality} options={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] as const} onChange={(quality) => setSettings({ quality })} />
      </div>
      <div className={css.row}>
        <span className={css.label}>Arena</span>
        <Segmented value={s.arena} options={ARENAS} onChange={(arena) => setSettings({ arena })} />
      </div>
      <p className={css.note}>Arena shows on Medium and High.</p>
      <div className={css.row}>
        <span className={css.label}>Color mode</span>
        <Segmented value={s.a11y.colorMode} options={COLOR_MODES} onChange={(v) => setA11y({ colorMode: v })} />
      </div>
      <h3>Camera</h3>
      <div className={css.row}>
        <span className={css.label}>Live camera</span>
        <Segmented value={s.liveCamera} options={LIVE_CAM} onChange={(liveCamera) => setSettings({ liveCamera })} />
      </div>
      <p className={css.note}>Behind goalie shows the net posts, your pads, five-hole, and hands. Switch while you play with the View button or V.</p>
      <div className={css.field}>
        <span className={css.label}>Field of view: {s.a11y.fovDeg}°</span>
        <input type="range" min={60} max={100} step={1} value={s.a11y.fovDeg}
          onChange={(e) => setA11y({ fovDeg: Number(e.target.value) })} aria-label="Field of view in degrees" />
      </div>
      <div className={css.switch}>
        <span className={css.label}>Mask view</span>
        <Segmented value={s.maskView ? 'on' : 'off'} options={ON_OFF} onChange={(v) => setSettings({ maskView: v === 'on' })} />
      </div>
      <p className={css.note}>Out-of-focus cage bars, as seen through a goalie mask. The middle stays clear.</p>
      <div className={css.switch}>
        <span className={css.label}>Crease radar</span>
        <Segmented value={s.creaseRadar ? 'on' : 'off'} options={ON_OFF} onChange={(v) => setSettings({ creaseRadar: v === 'on' })} />
      </div>
      <p className={css.note}>Top-right crease map and post-edge cues so you always know where the net is behind you.</p>
      <div className={css.switch}>
        <span className={css.label}>Head tracking (experimental)</span>
        <Segmented
          value={headTrack === 'off' ? 'off' : 'on'}
          options={ON_OFF}
          onChange={(v) => {
            if ((v === 'on') === (headTrack !== 'off')) return;
            void ht().then((m) => (v === 'on' ? m.startHeadTrack() : m.stopHeadTrack()));
          }}
        />
      </div>
      {headTrack === 'on' && (
        <>
          <div className={css.field}>
            <span className={css.label}>Head tracking strength: {Math.round(s.headTrackStrength * 100)}%</span>
            <input type="range" min={30} max={100} step={5} value={Math.round(s.headTrackStrength * 100)}
              onChange={(e) => setSettings({ headTrackStrength: Number(e.target.value) / 100 })} aria-label="Head tracking strength" />
          </div>
          <button type="button" className={css.secondary} onClick={() => void ht().then((m) => m.recenterHead())}>Recenter head</button>
        </>
      )}
      {headTrackError && <p className={css.notice} role="status">{headTrackError}</p>}
      <p className={css.note}>Webcam look &amp; lean to peek around screens. Runs locally in your browser; camera stops when turned off.</p>
      <h3>Controls</h3>
      <button type="button" className={css.secondary} onClick={() => set({ panel: 'controls' })}>Controls…</button>
      <div className={css.switch}>
        <span className={css.label}>Controls on screen</span>
        <Segmented value={s.showControls ? 'on' : 'off'} options={ON_OFF} onChange={(v) => setSettings({ showControls: v === 'on' })} />
      </div>
      <div className={css.row}>
        <span className={css.label}>Glove &amp; blocker</span>
        <Segmented value={s.handControl} options={[['auto', 'G button'], ['manual', 'Mouse / Touch']] as const} onChange={(handControl) => setSettings({ handControl })} />
      </div>
      <p className={css.note}>
        {s.handControl === 'auto'
          ? 'Press G to react with your glove/blocker on shots, or to cover loose rebounds near the crease.'
          : `Move your mouse or trackpad to aim the ${s.catches === 'R' ? 'blocker (left) and glove (right)' : 'glove (left) and blocker (right)'} manually.`}
      </p>
      {s.handControl === 'manual' && (
        <>
          <div className={css.switch}>
            <span className={css.label}>Trackpad aim</span>
            <Segmented value={s.trackpadAim ? 'on' : 'off'} options={ON_OFF} onChange={(v) => setSettings({ trackpadAim: v === 'on' })} />
          </div>
          {s.trackpadAim && (
            <div className={css.field}>
              <span className={css.label}>Trackpad reach: {Math.round(s.trackpadReach * 100)}%</span>
              <input type="range" min={30} max={100} step={5} value={Math.round(s.trackpadReach * 100)}
                onChange={(e) => setSettings({ trackpadReach: Number(e.target.value) / 100 })} aria-label="Trackpad reach" />
            </div>
          )}
          <p className={css.note}>For laptop trackpads: a short swipe reaches the whole net.</p>
        </>
      )}
      <div className={css.row}>
        <span className={css.label}>Touch controls</span>
        <Segmented value={s.touchControls} options={[['auto', 'Auto'], ['on', 'On'], ['off', 'Off']] as const} onChange={(touchControls) => setSettings({ touchControls })} />
      </div>
      <p className={css.note}>Gamepads work when connected (press any button). Left stick moves, {s.handControl === 'manual' && 'right stick aims, '}{s.a11y.pad.butterfly.length ? s.a11y.pad.butterfly.map(padLabel).join(' or ') : 'no button'} drops to the butterfly.</p>
      <div className={css.switch}>
        <span className={css.label}>Input lag offset: {s.lagMs} ms</span>
        <button type="button" className={css.small} onClick={() => set({ screen: 'calibrate', panel: null })}>Calibrate</button>
        <button type="button" className={css.small} onClick={() => setSettings({ lagMs: 0 })}>Reset</button>
      </div>
      <h3>Sound</h3>
      <div className={css.field}>
        <span className={css.label}>Volume: {Math.round(s.volume * 100)}%</span>
        <input type="range" min={0} max={100} step={5} value={Math.round(s.volume * 100)}
          onChange={(e) => setSettings({ volume: Number(e.target.value) / 100 })} aria-label="Volume" />
      </div>
      <div className={css.switch}>
        <span className={css.label}>Captions</span>
        <Segmented value={s.a11y.captions ? 'on' : 'off'} options={ON_OFF} onChange={(v) => setA11y({ captions: v === 'on' })} />
      </div>
      <h3>Comfort</h3>
      <div className={css.switch}>
        <span className={css.label}>Steady camera</span>
        <Segmented value={s.a11y.steadyCamera ? 'on' : 'off'} options={ON_OFF} onChange={(v) => setA11y({ steadyCamera: v === 'on' })} />
      </div>
      <div className={css.switch}>
        <span className={css.label}>Comfort vignette</span>
        <Segmented value={s.a11y.vignette ? 'on' : 'off'} options={ON_OFF} onChange={(v) => setA11y({ vignette: v === 'on' })} />
      </div>
      <div className={css.sheetBack}><button type="button" className={css.secondary} data-back onClick={back}>Back</button></div>
    </div>
  );
}

function SetupPanel() {
  const setup = useStore((s) => s.setup);
  const preset = useStore((s) => s.settings.preset);
  const catches = useStore((s) => s.settings.catches);
  const setSetup = useStore((s) => s.setSetup);
  const setSettings = useStore((s) => s.setSettings);
  const screen = useStore((s) => s.screen);
  const type = setup.shotType === 'auto' ? null : DEFAULT_CONFIG.shots[setup.shotType];
  const relDefault = DEFAULT_CONFIG.presets[preset].release;
  const play = useStore((s) => s.play);
  const set = useStore((s) => s.set);
  const playId = play ? PLAY_PRESET_IDS.find((id) => PLAY_PRESETS[id].name === play.name) ?? 'custom' : 'none';
  return (
    <div className={css.sheet} data-testid="setup">
      <h2>Shot setup</h2>
      <h3>The play</h3>
      <div className={css.field}>
        <span className={css.label}>Play</span>
        <select
          value={playId}
          aria-label="Play"
          onChange={(e) => {
            const id = e.target.value as (typeof PLAY_PRESET_IDS)[number] | 'none' | 'custom';
            if (id === 'custom') return;
            set({ play: id === 'none' ? null : structuredClone(PLAY_PRESETS[id]) });
          }}
        >
          <option value="none">None (single shooter)</option>
          {PLAY_PRESET_IDS.map((id) => <option key={id} value={id}>{PLAY_PRESETS[id].name}</option>)}
          {playId === 'custom' && <option value="custom">{play!.name} (custom)</option>}
        </select>
      </div>
      {play && <p className={css.note}>The play places the shooters. Shot type, speed, target and puck below still apply; preset and traffic don't.</p>}
      <div className={css.row}>
        <span className={css.label}>Preset</span>
        <Segmented value={preset} options={PRESETS} onChange={(p) => setSettings({ preset: p })} />
      </div>
      <div className={css.row}>
        <span className={css.label}>Shooter</span>
        <Segmented value={setup.handedness} options={[['auto', 'Auto'], ['L', 'Left'], ['R', 'Right']] as const} onChange={(handedness) => setSetup({ handedness })} />
      </div>
      <h3>The shot</h3>
      <div className={css.field}>
        <span className={css.label}>Shot type</span>
        <select value={setup.shotType} onChange={(e) => setSetup({ shotType: e.target.value as ShotType | 'auto' })} aria-label="Shot type">
          <option value="auto">Auto (from preset)</option>
          {SHOT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t[0].toUpperCase() + t.slice(1)} · windup {DEFAULT_CONFIG.shots[t].windup}s · {DEFAULT_CONFIG.shots[t].minMph}–{DEFAULT_CONFIG.shots[t].maxMph} mph
            </option>
          ))}
        </select>
      </div>
      <div className={css.field}>
        <label className={css.check}>
          <input type="checkbox" checked={setup.speedMph === null} onChange={(e) => setSetup({ speedMph: e.target.checked ? null : type ? Math.round((type.minMph + type.maxMph) / 2) : 70 })} />
          Speed from shot type and difficulty
        </label>
        {setup.speedMph !== null && (
          <>
            <span className={css.label}>Speed: {setup.speedMph} mph</span>
            <input type="range" min={DEFAULT_CONFIG.minMph} max={110} value={setup.speedMph} onChange={(e) => setSetup({ speedMph: Number(e.target.value) })} aria-label="Shot speed" />
          </>
        )}
      </div>
      <div className={css.field}>
        <label className={css.check}>
          <input type="checkbox" checked={setup.release === null} onChange={(e) => setSetup({ release: e.target.checked ? null : { x: relDefault[0], y: relDefault[1] } })} />
          Release point from preset
        </label>
        {setup.release !== null && (
          <>
            <span className={css.label}>Distance from goal line: {Math.round(89 - setup.release.x)} ft</span>
            <input type="range" min={6} max={60} value={Math.round(89 - setup.release.x)} onChange={(e) => setSetup({ release: { ...setup.release!, x: 89 - Number(e.target.value) } })} aria-label="Release distance" />
            <span className={css.label}>Across: {setup.release.y.toFixed(0)} ft ({setup.release.y < 0 ? "goalie's left" : setup.release.y > 0 ? "goalie's right" : 'center'})</span>
            <input type="range" min={-30} max={30} value={setup.release.y} onChange={(e) => setSetup({ release: { ...setup.release!, y: Number(e.target.value) } })} aria-label="Release across" />
          </>
        )}
      </div>
      <div className={css.field}>
        <label className={css.check}>
          <input type="checkbox" checked={setup.target === null} onChange={(e) => setSetup({ target: e.target.checked ? null : { y: 0, z: 1 } })} />
          Random target
        </label>
        {setup.target !== null && <p className={css.note}>Click the net to set the target.</p>}
        {setup.target !== null && <NetDiagram catches={catches} y={setup.target.y} z={setup.target.z} width={300} onPick={(y, z) => setSetup({ target: { y, z } })} />}
      </div>
      <h3>Traffic and puck</h3>
      <div className={css.field}>
        <span className={css.label}>Traffic</span>
        <select value={setup.traffic} onChange={(e) => setSetup({ traffic: e.target.value as typeof setup.traffic })} aria-label="Traffic">
          <option value="auto">Auto (from difficulty)</option>
          <option value="none">None</option>
          <option value="screen">Screen in front</option>
          <option value="tip">Tip in front</option>
          <option value="deflection">Deflection off a stick</option>
        </select>
      </div>
      <div className={css.field}>
        <span className={css.label}>Puck</span>
        <select value={setup.puckMotion} onChange={(e) => setSetup({ puckMotion: e.target.value as typeof setup.puckMotion })} aria-label="Puck motion">
          <option value="auto">Auto (from difficulty)</option>
          <option value="clean">Clean</option>
          <option value="wobble">Wobbling</option>
          <option value="knuckle">Knuckling</option>
        </select>
      </div>
      <p className={css.note}>Applies from the next shot.</p>
      {screen === 'play' && <button type="button" className={css.primary} onClick={() => nextShot()}>Shoot it</button>}
      <div className={css.sheetBack}><button type="button" className={css.secondary} data-back onClick={back}>Back</button></div>
    </div>
  );
}
