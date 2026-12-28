import type { Page } from '@playwright/test';

/** Which tile on the main menu holds each game mode; null: the mode is a tile of its own. */
const TILE = {
  'Full game': 'Play', 'New game': 'Play', '3-on-3 Overtime': 'Play', 'Challenge a friend': 'Play',
  '5v4 Penalty kill': 'Situations', '6v5 Empty net': 'Situations',
  'Daily Shootout': null,
  'Scenario creator': 'Create and learn', 'Controls tutorial': 'Create and learn',
} as const;
export type Mode = keyof typeof TILE;

/** Main menu: open the tile, then pick the mode. */
export async function openMode(page: Page, mode: Mode): Promise<void> {
  const tile = TILE[mode];
  await page.getByRole('navigation', { name: 'Game modes' }).getByRole('button', { name: new RegExp(`^${tile ?? mode}`) }).click();
  if (tile) await page.getByRole('region', { name: tile }).getByRole('button', { name: mode }).click();
}

/** Main menu: open Quick setup (mode, shot, difficulty). */
export const openQuickSetup = (page: Page): Promise<void> => page.getByRole('button', { name: /^Change setup/ }).click();
