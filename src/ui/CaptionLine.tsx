import { useEffect, useState } from 'react';
import css from './app.module.css';
import { recentCaptions } from './captions';
import { useStore } from './store';

const buf: string[] = []; // reused between polls

/** Text captions for sound events (stick, pads, post...), polled every 100 ms while the setting is on. */
export function Captions() {
  const on = useStore((s) => s.settings.a11y.captions);
  const [text, setText] = useState('');
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setText(buf.slice(0, recentCaptions(performance.now(), buf)).join(' ')), 100);
    return () => clearInterval(id);
  }, [on]);
  if (!on || !text) return null;
  return <div className={css.captions} data-testid="captions" role="status">{text}</div>;
}
