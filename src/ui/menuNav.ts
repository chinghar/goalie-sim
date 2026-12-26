// Gamepad and arrow-key navigation for menus and panels: moves the browser's own focus, so it works on every control.

const FOCUSABLE = 'button:not([disabled]), select, input, summary, a[href]';

/** What can be pressed now: inside the open dialog, else on the page. */
function scope(): ParentNode {
  const open = document.querySelectorAll('dialog[open]');
  return open[open.length - 1] ?? document;
}
const targets = (): HTMLElement[] => [...scope().querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.offsetParent !== null && e.getClientRects().length > 0);

/** Moves the focus to the nearest control in a direction. dx, dy: -1, 0 or 1. */
export function moveFocus(dx: number, dy: number): void {
  document.documentElement.dataset.pad = '';
  const list = targets();
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !list.includes(cur)) {
    (list.find((e) => e.dataset.primary !== undefined) ?? list[0])?.focus();
    return;
  }
  // Left and right change a slider or a drop-down instead of leaving it.
  if (dx && (cur instanceof HTMLSelectElement || (cur instanceof HTMLInputElement && cur.type === 'range'))) {
    if (cur instanceof HTMLSelectElement) {
      let i = cur.selectedIndex + dx;
      while (cur.options[i]?.disabled) i += dx;
      if (!cur.options[i]) return;
      cur.selectedIndex = i;
      cur.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      // React tracks the value itself: set it through the native setter so it sees the change.
      const next = String(Number(cur.value) + dx * Number(cur.step || 1));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(cur, next);
      cur.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return;
  }
  const a = cur.getBoundingClientRect();
  let best: HTMLElement | null = null, bestCost = Infinity;
  for (const e of list) {
    if (e === cur) continue;
    const b = e.getBoundingClientRect();
    // Gap along the direction of travel, and how far to the side (0 when the two overlap).
    const along = dx ? (dx > 0 ? b.left - a.right : a.left - b.right) : dy > 0 ? b.top - a.bottom : a.top - b.bottom;
    const side = dx ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
    if (along < -4) continue;
    const off = dx ? Math.abs(b.top + b.bottom - a.top - a.bottom) / 2 : Math.abs(b.left - a.left);
    const cost = Math.max(0, along) + side * 3 + off * 0.2;
    if (cost < bestCost) { bestCost = cost; best = e; }
  }
  best?.focus();
  best?.scrollIntoView({ block: 'nearest' });
}

export const pressFocused = (): void => {
  const e = document.activeElement as HTMLElement | null;
  if (e && targets().includes(e)) e.click();
  else moveFocus(0, 1);
};

/** Back: the Back, Cancel or Close button of whatever is on top. */
export const goBack = (): void => {
  const all = scope().querySelectorAll<HTMLElement>('[data-back]');
  all[all.length - 1]?.click();
};
