import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

const OUT_MS = 140;

/** When the element is taken away, a still copy of it fades out. The element itself goes at once, so nothing waits for it. */
export function useFadeOut(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      const at = el?.parentElement;
      if (!el || !at || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const r = el.getBoundingClientRect(), ghost = el.cloneNode(true) as HTMLElement;
      for (const e of [ghost, ...ghost.querySelectorAll('*')]) for (const a of ['id', 'data-testid', 'data-tray', 'data-back', 'data-primary']) e.removeAttribute(a);
      ghost.inert = true;
      ghost.dataset.ghost = '';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.pointerEvents = 'none';
      // Held where it was, so its room can close up. A wrapper with no height of its own already holds a fixed panel.
      if (r.height > 0) Object.assign(ghost.style, { position: 'fixed', inset: 'auto', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, minHeight: '0', maxHeight: 'none', margin: '0' });
      at.append(ghost);
      ghost.scrollTop = el.scrollTop;
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT_MS, easing: 'ease-in', fill: 'forwards' }).onfinish = () => ghost.remove();
    };
  }, [ref]);
}

/** How long the word for a result, or a goal's note, stays up. */
const FLASH_MS = 4000;
/** Whether `value` is there and came less than that long ago. */
export function useFresh(value: unknown): boolean {
  const [old, setOld] = useState<unknown>(null);
  useEffect(() => {
    if (!value) return;
    const id = setTimeout(() => setOld(value), FLASH_MS);
    return () => { clearTimeout(id); setOld(null); };
  }, [value]);
  return !!value && old !== value;
}
