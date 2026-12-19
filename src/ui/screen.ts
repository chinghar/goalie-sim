import { useSyncExternalStore } from 'react';

/** Upright phone: the result becomes a bottom sheet and the touch controls step aside for it (matches app.module.css). */
export const PHONE_UPRIGHT = '(max-width: 599px) and (orientation: portrait)';

/** Whether a CSS media query matches, updating on change (rotation, resize). False where matchMedia is missing. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = typeof window !== 'undefined' ? window.matchMedia?.(query) : undefined;
      m?.addEventListener('change', cb);
      return () => m?.removeEventListener('change', cb);
    },
    () => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true,
    () => false,
  );
}
