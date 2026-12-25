import { lazy, Suspense, useEffect, useRef } from 'react';
import { nextShot, openEditor, startTutorial } from './actions';
import css from './app.module.css';
import { ModeSelect } from './DrillUI';
import { DIFFS, PRESETS, Segmented } from './Segmented';
import { session } from './session';
import { useStore } from './store';
import { currentScenario } from './actions';

const GameMenu = lazy(() => import('./GameMenu').then((m) => ({ default: m.GameMenu })));
const vr = () => import('./vr');

export function Menu() {
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const set = useStore((s) => s.set);
  const notice = useStore((s) => s.notice);
  const vrSupported = useStore((s) => s.vrSupported);
  const vrError = useStore((s) => s.vrError);
  const vrMod = useRef<{ enterVr: () => Promise<void> } | null>(null);
  // Preload the tiny vr chunk only when a VR headset is supported so click keeps user activation.
  useEffect(() => {
    if (vrSupported) void vr().then((m) => { vrMod.current = m; });
  }, [vrSupported]);
  const change = (p: Parameters<typeof setSettings>[0]) => {
    setSettings(p);
    session.preview(currentScenario());
  };
  return (
    <div className={css.menu}>
      <h1 className={css.title}>Goalie Sim</h1>
      <p className={css.sub}>Read 5v5 attacks, track shots, and protect the crease.</p>
      <button type="button" className={css.primary} onClick={() => { set({ activePlay: null, possessionLock: null }); nextShot(true); }}>
        Face a shot
      </button>
      {vrSupported && (
        <button type="button" className={css.secondary} onClick={() => void (vrMod.current ? vrMod.current.enterVr() : vr().then((m) => m.enterVr()))}>
          Enter VR
        </button>
      )}
      {vrError && <p className={css.notice} role="status">{vrError}</p>}

      <div className={css.menuSection}>
        <div className={css.sectionLabel}>Quick setup</div>
        <ModeSelect />
        <div className={css.row}>
          <span className={css.label}>Shot</span>
          <Segmented value={settings.preset} options={PRESETS} onChange={(preset) => change({ preset })} />
        </div>
        <div className={css.row}>
          <span className={css.label}>Difficulty</span>
          <Segmented value={settings.difficulty} options={DIFFS} onChange={(difficulty) => change({ difficulty })} />
        </div>
      </div>

      <div className={css.menuSection}>
        <div className={css.sectionLabel}>Game modes</div>
        <div className={css.modeGrid}>
          <Suspense fallback={null}><GameMenu /></Suspense>
          <button type="button" className={css.secondary} onClick={() => void import('./overtime').then((m) => m.startOvertime('broadcast'))}>
            3-on-3 Overtime
          </button>
          <button type="button" className={css.secondary} onClick={() => { set({ activePlay: null, possessionLock: 'powerPlay5v4' }); nextShot(true); }}>
            5v4 Penalty kill
          </button>
          <button type="button" className={css.secondary} onClick={() => { set({ activePlay: null, possessionLock: 'emptyNet6v5' }); nextShot(true); }}>
            6v5 Empty net
          </button>
          <button type="button" className={css.secondary} onClick={() => set({ screen: 'shootout', panel: null })}>
            Daily Shootout
          </button>
          <button type="button" className={css.secondary} onClick={() => set({ screen: 'realgames', panel: null })}>
            Real games
          </button>
          <button type="button" className={css.secondary} onClick={openEditor}>
            Scenario creator
          </button>
          <button type="button" className={css.secondary} onClick={startTutorial}>
            Controls tutorial
          </button>
        </div>
      </div>

      <div className={css.links}>
        <button type="button" className={css.link} onClick={() => set({ panel: 'setup' })}>Shot setup</button>
        <button type="button" className={css.link} onClick={() => set({ panel: 'settings' })}>Settings</button>
        <button type="button" className={css.link} onClick={() => set({ screen: 'calibrate' })}>Calibrate input lag</button>
        <button type="button" className={css.link} onClick={() => set({ screen: 'stats' })}>Stats and history</button>
      </div>
      {notice && <p className={css.notice} role="alert">{notice}</p>}
    </div>
  );
}
