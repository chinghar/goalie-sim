import { beforeEach, expect, test } from 'vitest';
import { CAPTION, clearCaptions, pushCaption, recentCaptions } from '../../src/ui/captions';

beforeEach(clearCaptions);

test('recent captions: oldest first, expire after 1.2 s', () => {
  const out: string[] = [];
  pushCaption(CAPTION.stick, 0);
  pushCaption(CAPTION.skate, 10);
  expect(recentCaptions(500, out)).toBe(2);
  expect(out.slice(0, 2)).toEqual(['[stick]', '[skates]']);
  expect(recentCaptions(1300, out)).toBe(0);
});

test('clearCaptions empties the ring', () => {
  const out: string[] = [];
  pushCaption(CAPTION.net, 0);
  clearCaptions();
  expect(recentCaptions(10, out)).toBe(0);
});

test('only the newest 3 are kept, newest last', () => {
  const out: string[] = [];
  const kinds = ['stick', 'puck', 'post', 'skate', 'board', 'net', 'stick', 'puck', 'post', 'net'] as const;
  for (const k of kinds) pushCaption(CAPTION[k], 100);
  expect(recentCaptions(100, out)).toBe(3);
  expect(out.slice(0, 3)).toEqual(['[pads]', '[post]', '[net]']);
});

test('a burst of sounds does not push out a fresh callout', () => {
  const out: string[] = [];
  pushCaption('Screen!', 0);
  for (const k of ['skate', 'stick', 'skate', 'puck'] as const) pushCaption(CAPTION[k], 20);
  expect(recentCaptions(100, out)).toBe(3);
  expect(out.slice(0, 3)).toEqual(['Screen!', '[skates]', '[pads]']);
  // Once it has expired, it gives up its place.
  pushCaption(CAPTION.net, 1210);
  expect(recentCaptions(1210, out)).toBe(3);
  expect(out.slice(0, 3)).toEqual(['[skates]', '[pads]', '[net]']);
});
