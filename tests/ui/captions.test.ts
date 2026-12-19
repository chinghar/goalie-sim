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
