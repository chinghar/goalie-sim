import { useEffect, useRef, useState, type ReactNode } from 'react';
import { currentScenario, nextShot, openEditor, startTutorial } from './actions';
import { useFadeOut } from './exit';
import css from './menu.module.css';
import { ModeSelect } from './DrillUI';
import { MODE_INFO, OWN_SETUP } from './drills';
import { ContinueCard, GameDialogs, type GameDialog } from './GameMenu';
import { droppedThisVisit, loadGame } from './gameSave';
import { BigIcon, Icon, type ModeIcon } from './MenuIcons';
import { moveFocus } from './menuNav';
import { DIFFS, PRESET_LABEL, PRESETS, Segmented } from './Segmented';
import { session } from './session';
import { useStore } from './store';

const vr = () => import('./vr');
const ch = () => import('./challenge');

/** A tray above the deck. */
function TraySheet({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useFadeOut(ref);
  return <section ref={ref} className={css.tray} data-tray tabIndex={-1} aria-label={label}>{children}</section>;
}

type Tray = 'setup' | 'play' | 'situations' | 'create';
interface Mode { icon: ModeIcon; name: string; desc: string; go: () => void }

const ARROWS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** What opened a panel from the menu: gets the focus back when the menu returns. */
let returnTo: string | null = null;

export function Menu() {
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const set = useStore((s) => s.set);
  const notice = useStore((s) => s.notice);
  const vrSupported = useStore((s) => s.vrSupported);
  const vrError = useStore((s) => s.vrError);
  const vrMod = useRef<{ enterVr: () => Promise<void> } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [saved] = useState(loadGame);
  const [tray, setTray] = useState<Tray | null>(null);
  const [dialog, setDialog] = useState<GameDialog | null>(null);

  // Preload the tiny vr chunk only when a VR headset is supported so click keeps user activation.
  useEffect(() => {
    if (vrSupported) void vr().then((m) => { vrMod.current = m; });
  }, [vrSupported]);
  useEffect(() => {
    document.getElementById('boot')?.remove();
    if (returnTo) root.current?.querySelector<HTMLElement>(`[data-id="${returnTo}"]`)?.focus();
    returnTo = null;
    return () => useStore.getState().set({ menuSetup: false });
  }, []);
  // An open tray takes the focus; closing it gives the focus back to the button that opened it.
  const lastTray = useRef<Tray | null>(null);
  useEffect(() => {
    const to = tray ? '[data-tray]' : lastTray.current && `[data-id="${lastTray.current}"]`;
    if (to) root.current?.querySelector<HTMLElement>(to)?.focus();
    lastTray.current = tray;
  }, [tray]);

  const openTray = (t: Tray | null) => {
    setTray(t);
    set({ menuSetup: t === 'setup' });
  };
  const change = (p: Parameters<typeof setSettings>[0]) => {
    setSettings(p);
    session.preview(currentScenario());
  };
  const face = (possessionLock: 'powerPlay5v4' | 'emptyNet6v5' | null = null) => { set({ activePlay: null, possessionLock }); nextShot(true); };
  const leave = (id: string, p: Parameters<typeof set>[0]) => { returnTo = id; set(p); };

  const level = DIFFS.find(([d]) => d === settings.difficulty)?.[1];
  const { wins, losses } = saved.record;
  const groups: ({ title: string; line: ReactNode } & ({ id: Exclude<Tray, 'setup'>; modes: Mode[] } | { id: 'daily'; go: () => void }))[] = [
    { id: 'play', title: 'Play', line: wins + losses > 0 ? `Games: ${wins}–${losses}` : 'Full game, overtime, friends', modes: [
      saved.current
        ? { icon: 'game', name: 'New game', desc: 'Pick two teams and start over.', go: () => setDialog('abandon') }
        : { icon: 'game', name: 'Full game (NHL)', desc: 'Pick two teams and play three periods.', go: () => setDialog('new') },
      { icon: 'overtime', name: '3-on-3 Overtime (NHL)', desc: 'Sudden death: the next goal wins.', go: () => setDialog('ot') },
      { icon: 'challenge', name: 'Challenge a friend', desc: `Face 10 shots at ${level}, then send them the same 10.`, go: () => void ch().then((m) => m.startChallenge()) },
    ] },
    { id: 'situations', title: 'Situations', line: 'Penalty kill, empty net', modes: [
      { icon: 'penaltyKill', name: '5v4 Penalty kill', desc: 'Your team is one skater short.', go: () => face('powerPlay5v4') },
      { icon: 'emptyNet', name: '6v5 Empty net', desc: 'They pulled their goalie for a sixth attacker.', go: () => face('emptyNet6v5') },
    ] },
    { id: 'daily', title: 'Daily Shootout', line: 'New every day', go: () => leave('daily', { screen: 'shootout', panel: null }) },
    { id: 'create', title: 'Create and learn', line: 'Plays, controls', modes: [
      { icon: 'creator', name: 'Scenario creator', desc: 'Draw a play, then face it.', go: () => { returnTo = 'create'; openEditor(); } },
      { icon: 'tutorial', name: 'Controls tutorial', desc: 'Learn each move, one step at a time.', go: startTutorial },
    ] },
  ];
  const group = groups.find((g) => g.id === tray);
  const status = notice ?? vrError ?? (droppedThisVisit() ? 'Your saved game was from an older version and was removed.' : null);
  const own = OWN_SETUP[settings.mode];
  const setupLine = [MODE_INFO[settings.mode].label, !own && PRESET_LABEL[settings.preset], own !== 'both' && level].filter(Boolean).join(', ');

  return (
    <div
      ref={root}
      className={css.menu}
      data-testid="menu"
      onPointerDown={() => { delete document.documentElement.dataset.pad; }}
      onKeyDown={(e) => {
        if (dialog) return;
        if (e.key === 'Escape' && tray) openTray(null);
        const arrow = ARROWS[e.key];
        if (arrow && !(e.target instanceof HTMLSelectElement)) { e.preventDefault(); moveFocus(arrow[0], arrow[1]); }
      }}
    >
      <h1 className={css.wordmark} data-dim={tray === 'setup' || undefined}>Goalie <br />Sim</h1>
      <div className={css.bottom}>
        {status && <p className={css.status} role={notice ? 'alert' : 'status'}>{status}</p>}
        {tray && (
          <TraySheet key={tray} label={group?.title ?? 'Quick setup'}>
            <header className={css.trayHead}>
              <h2>{group?.title ?? 'Quick setup'}</h2>
              <button type="button" className={css.close} data-back onClick={() => openTray(null)} aria-label="Close"><Icon name="close" /></button>
            </header>
            {group && 'modes' in group ? (
              <div className={css.modes}>
                {group.modes.map((m) => (
                  <button key={m.name} type="button" className={css.mode} onClick={m.go} aria-label={m.name}>
                    <BigIcon name={m.icon} />
                    <span><b>{m.name}</b><span className={css.desc}>{m.desc}</span></span>
                  </button>
                ))}
              </div>
            ) : (
              <div className={css.setup}>
                <ModeSelect />
                {!own && <div>
                  <div className={css.label}>Shot</div>
                  <Segmented value={settings.preset} options={PRESETS} onChange={(preset) => change({ preset })} />
                </div>}
                {own !== 'both' && <div>
                  <div className={css.label}>Difficulty</div>
                  <Segmented value={settings.difficulty} options={DIFFS} onChange={(difficulty) => change({ difficulty })} />
                </div>}
                {/* Phones only: the tray covers the deck's own button. It closes first, so a notice (no imported shots) is not behind it. */}
                <button type="button" className={`${css.face} ${css.trayFace}`} onClick={() => { openTray(null); face(); }}>Face a shot</button>
              </div>
            )}
          </TraySheet>
        )}
        <div className={saved.current ? css.deckSaved : css.deck}>
          {saved.current && <ContinueCard game={saved.current} />}
          <div className={css.start}>
            <button type="button" className={saved.current ? css.faceSecond : css.face} data-primary={saved.current ? undefined : ''} onClick={() => face()}>Face a shot</button>
            <button type="button" className={css.change} data-id="setup" aria-expanded={tray === 'setup'} aria-label={`Change setup: ${setupLine}`} onClick={() => openTray(tray === 'setup' ? null : 'setup')}>
              <span>{setupLine}</span><b>Change setup</b>
            </button>
          </div>
          <nav className={css.groups} aria-label="Game modes">
            {groups.map((g) => (
              <button key={g.id} type="button" className={css.group} data-id={g.id} aria-expanded={'go' in g ? undefined : tray === g.id} onClick={'go' in g ? g.go : () => openTray(tray === g.id ? null : g.id)}>
                <b>{g.title}</b><span className={css.desc}>{g.line}</span>
              </button>
            ))}
          </nav>
        </div>
      </div>
      <nav className={css.utility} aria-label="Tools">
        {vrSupported && (
          <button type="button" onClick={() => void (vrMod.current ? vrMod.current.enterVr() : vr().then((m) => m.enterVr()))}><Icon name="vr" />Enter VR</button>
        )}
        {([
          ['Settings', 'settings', { panel: 'settings' }],
          ['Shot setup', 'setup', { panel: 'setup' }],
          ['Calibrate input lag', 'lag', { screen: 'calibrate' }],
          ['Stats and history', 'stats', { screen: 'stats' }],
        ] as const).map(([label, icon, to]) => (
          <button key={label} type="button" data-id={`u-${icon}`} onClick={() => leave(`u-${icon}`, to)}><Icon name={icon} />{label}</button>
        ))}
      </nav>
      <GameDialogs open={dialog} setOpen={setDialog} />
    </div>
  );
}
