import { Component, type ReactNode } from 'react';
import css from './app.module.css';

/** Shown instead of a blank page when the game cannot go on: no 3D graphics, or a file that did not arrive (bad connection, or a new version published during the visit). */
export class Failed extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidCatch() { document.getElementById('boot')?.remove(); }
  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    const no3d = String(error).includes('WebGL');
    return (
      <main className={css.panel} role="alert">
        <h2>{no3d ? 'No 3D graphics' : 'The game stopped'}</h2>
        <p className={css.meta}>
          {no3d
            ? "Goalie Sim needs WebGL, and this browser has it turned off. Turn on hardware (graphics) acceleration in the browser's settings and reload, or open this page in another browser."
            : 'A part of the game did not load. Check your connection, then reload. Finished shots and saved games are kept.'}
        </p>
        <button type="button" className={css.primary} onClick={() => location.reload()}>Reload</button>
      </main>
    );
  }
}
