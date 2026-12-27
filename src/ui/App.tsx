import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Scene } from '../render/Scene';
import { applyShare, currentScenario } from './actions';
import css from './app.module.css';
import { LOOK } from '../render/look';
import { session } from './session';
import { useStore } from './store';

const DrillPrompt = lazy(() => import('./DrillUI').then((m) => ({ default: m.DrillPrompt })));
const DrillSummary = lazy(() => import('./DrillUI').then((m) => ({ default: m.DrillSummary })));

const Menu = lazy(() => import('./Menu').then((m) => ({ default: m.Menu })));
const TouchControls = lazy(() => import('./TouchControls').then((m) => ({ default: m.TouchControls })));

const Captions = lazy(() => import('./CaptionLine').then((m) => ({ default: m.Captions })));
const Vignette = lazy(() => import('./Vignette').then((m) => ({ default: m.Vignette })));
const StartCount = lazy(() => import('./StartCount').then((m) => ({ default: m.StartCount })));
const Hud = lazy(() => import('./Hud').then((m) => ({ default: m.Hud })));
const CreaseRadar = lazy(() => import('./CreaseRadar').then((m) => ({ default: m.CreaseRadar })));
const MaskView = lazy(() => import('./MaskView').then((m) => ({ default: m.MaskView })));
const ResultPanel = lazy(() => import('./ResultPanel').then((m) => ({ default: m.ResultPanel })));
const Panels = lazy(() => import('./Panels').then((m) => ({ default: m.Panels })));

const GameCard = lazy(() => import('./GameUI').then((m) => ({ default: m.GameCard })));
const ChallengeCard = lazy(() => import('./ChallengeUI').then((m) => ({ default: m.ChallengeCard })));
const Calibration = lazy(() => import('./Calibration').then((m) => ({ default: m.Calibration })));
const Stats = lazy(() => import('./StatsScreen').then((m) => ({ default: m.Stats })));
const Editor = lazy(() => import('./Editor').then((m) => ({ default: m.Editor })));
const RealGamesScreen = lazy(() => import('./RealGamesScreen').then((m) => ({ default: m.RealGamesScreen })));
const ShootoutScreen = lazy(() => import('./ShootoutScreen').then((m) => ({ default: m.ShootoutScreen })));
const Tutorial = lazy(() => import('./Tutorial').then((m) => ({ default: m.Tutorial })));
const SkaterDebugHud = lazy(() => import('../render/SkaterDebug').then((m) => ({ default: m.SkaterDebugHud })));
const AiDebugHud = lazy(() => import('../render/AiDebug').then((m) => ({ default: m.AiDebugHud })));
const OvertimeUI = lazy(() => import('./OvertimeUI').then((m) => ({ default: m.OvertimeUI })));
const IS_EMBED = new URLSearchParams(location.search).get('embed') === '1';
const DEBUG_SKATER = new URLSearchParams(location.search).get('debugSkater') === '1';
const DEBUG_AI = new URLSearchParams(location.search).get('debugAI') === '1';

export function App() {
  const screen = useStore((s) => s.screen);
  const panel = useStore((s) => s.panel);
  const embed = useStore((s) => s.embed);
  const sceneReady = useStore((s) => s.sceneReady);
  const settling = useStore((s) => s.starting === 0);
  // Draw the menu as soon as its code arrives: left to itself, React holds back a replaced placeholder for 300 ms.
  const [, menuLoaded] = useState(false);
  useEffect(() => { void import('./Menu').then(() => menuLoaded(true), () => {}); }, []);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let dead = false;
    void import('./input').then((m) => { if (!dead && wrap.current) stop = m.attachInput(wrap.current); });
    return () => { dead = true; stop?.(); };
  }, []);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let dead = false;
    void import('./gamepad').then((m) => { if (!dead) stop = m.attachGamepad(); });
    return () => { dead = true; stop?.(); };
  }, []);
  // The boot screen (index.html) goes when the menu shows, or at once if this visit starts somewhere else.
  useEffect(() => { if (IS_EMBED || screen !== 'menu' || panel) document.getElementById('boot')?.remove(); }, [screen, panel]);
  // Going into play, a still copy of the old screen fades out. The screen itself must go at once: the shootout and
  // real games screens settle an unfinished shot as a goal whenever they draw.
  const leaving = useRef<HTMLDivElement>(null);
  useEffect(() => useStore.subscribe((s, was) => {
    const box = leaving.current;
    if (!box) return;
    if (s.screen === 'play' && was.screen !== 'play' && s.tutorialStep === null) {
      const old = [...wrap.current!.children].filter((c) => c !== box && !c.querySelector('canvas'));
      box.replaceChildren(...old.map((c) => c.cloneNode(true)));
      old.forEach((c, i) => { box.children[i]!.scrollTop = c.scrollTop; });
    } else if (s.starting !== was.starting && s.starting !== 0) box.replaceChildren();
  }), []);
  const colorMode = useStore((s) => s.settings.a11y.colorMode);
  useEffect(() => {
    const st = document.documentElement.style;
    st.setProperty('--save', LOOK.colorModes[colorMode].save);
    st.setProperty('--goal', LOOK.colorModes[colorMode].goal);
  }, [colorMode]);
  useEffect(() => {
    const hash = location.hash;
    if (IS_EMBED) {
      void import('./embed').then((m) => m.openEmbed(hash), () => {
        useStore.getState().set({ screen: 'play', embed: { title: 'Goalie Sim', openUrl: location.origin + location.pathname, error: 'could not load' } });
      });
    } else if (hash.startsWith('#c=')) {
      history.replaceState(null, '', location.pathname + location.search);
      void import('./challenge').then((m) => m.openChallengeLink(hash));
    } else if (hash.length > 1) {
      // A shared play in the URL opens in the editor; the hash is then cleared so a reload keeps local edits.
      void import('./playEdit').then(({ decodeShare }) => {
        const shared = decodeShare(hash);
        if (shared) {
          history.replaceState(null, '', location.pathname + location.search);
          if (typeof shared === 'string') useStore.getState().set({ notice: `Couldn't open the shared play: ${shared}.` });
          else applyShare(shared);
        }
      });
    }
    if (!session.sim) session.preview(currentScenario());
    if (!IS_EMBED) {
      const xr = (navigator as unknown as { xr?: { isSessionSupported?: (m: string) => Promise<boolean> } }).xr;
      void xr?.isSessionSupported?.('immersive-vr').then((ok) => { if (ok) useStore.getState().set({ vrSupported: true }); }, () => {});
    }
  }, []);
  return (
    <div ref={wrap} className={css.app}>
      <div className={screen === 'play' ? css.canvasPlay : css.canvas}>
        <Scene />
      </div>
      {(screen === 'menu' || settling || !sceneReady) && !IS_EMBED && <div className={sceneReady ? css.coverGone : css.cover} />}
      {screen === 'menu' && !panel && !IS_EMBED && <Suspense fallback={null}><Menu /></Suspense>}
      {screen === 'play' && (
        <>
          <Suspense fallback={null}><Vignette /></Suspense>
          <Suspense fallback={null}><MaskView /></Suspense>
          <Suspense fallback={null}><Captions /></Suspense>
          <Suspense fallback={null}><DrillPrompt /></Suspense>
          <Suspense fallback={null}><Hud /></Suspense>
          <Suspense fallback={null}><OvertimeUI /></Suspense>
          <Suspense fallback={null}><CreaseRadar /></Suspense>
          <Suspense fallback={null}><ResultPanel /></Suspense>
          <Suspense fallback={null}><GameCard /></Suspense>
          <Suspense fallback={null}><ChallengeCard /></Suspense>
          {embed?.error && (
            <div className={css.panel} data-testid="embed-error">
              <h2>Goalie Sim</h2>
              <p className={css.meta}>Couldn't open the embedded scenario: {embed.error}.</p>
              <a className={css.link} href={embed.openUrl} target="_blank" rel="noopener">Open Goalie Sim</a>
            </div>
          )}
          <Suspense fallback={null}><DrillSummary /></Suspense>
          {!embed?.error && <Suspense fallback={null}><TouchControls /></Suspense>}
          <Suspense fallback={null}><Tutorial /></Suspense>
          <Suspense fallback={null}><StartCount /></Suspense>
          {DEBUG_SKATER && <Suspense fallback={null}><SkaterDebugHud /></Suspense>}
          {DEBUG_AI && <Suspense fallback={null}><AiDebugHud /></Suspense>}
        </>
      )}
      <div ref={leaving} className={settling ? css.leaving : undefined} inert aria-hidden="true" />
      {screen === 'calibrate' && <Suspense fallback={null}><Calibration /></Suspense>}
      {screen === 'stats' && <Suspense fallback={null}><Stats /></Suspense>}
      {screen === 'editor' && <Suspense fallback={null}><Editor /></Suspense>}
      {screen === 'shootout' && <Suspense fallback={null}><ShootoutScreen /></Suspense>}
      {screen === 'realgames' && <Suspense fallback={null}><RealGamesScreen /></Suspense>}
      {panel && <Suspense fallback={null}><Panels /></Suspense>}
    </div>
  );
}
