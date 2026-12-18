import { useEffect, useRef } from 'react';
import { Scene } from '../render/Scene';
import { currentScenario } from './actions';
import { Calibration } from './Calibration';
import { DrillPrompt, DrillSummary } from './DrillUI';
import css from './app.module.css';
import { Hud } from './Hud';
import { attachGamepad } from './gamepad';
import { attachInput } from './input';
import { Menu } from './Menu';
import { Panels } from './Panels';
import { ResultPanel } from './ResultPanel';
import { session } from './session';
import { useStore } from './store';
import { Stats } from './StatsScreen';
import { TouchControls } from './TouchControls';
import { Tutorial } from './Tutorial';

export function App() {
  const screen = useStore((s) => s.screen);
  const panel = useStore((s) => s.panel);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => attachInput(wrap.current!), []);
  useEffect(() => attachGamepad(), []);
  useEffect(() => {
    if (!session.sim) session.preview(currentScenario());
  }, []);
  return (
    <div ref={wrap} className={css.app}>
      <div className={screen === 'play' ? css.canvasPlay : css.canvas}>
        <Scene />
      </div>
      {screen === 'menu' && !panel && <Menu />}
      {screen === 'play' && (
        <>
          <DrillPrompt />
          <Hud />
          <ResultPanel />
          <DrillSummary />
          <TouchControls />
          <Tutorial />
        </>
      )}
      {screen === 'calibrate' && <Calibration />}
      {screen === 'stats' && <Stats />}
      {panel && <Panels />}
    </div>
  );
}
