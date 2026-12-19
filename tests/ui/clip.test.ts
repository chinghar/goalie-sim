import { expect, test } from 'vitest';
import { clipCaption, clipFileName, pickMime } from '../../src/ui/clip';

// Clip export helpers: video format, file name and caption text.
test('pickMime takes the first supported format, MP4 first', () => {
  expect(pickMime((t) => t.startsWith('video/webm'))).toBe('video/webm;codecs=vp9');
  expect(pickMime(() => true)).toBe('video/mp4;codecs=avc1');
  expect(pickMime(() => false)).toBeNull();
});

test('clipFileName: outcome, local time, extension from the format', () => {
  const at = new Date(2026, 11, 19, 9, 5);
  expect(clipFileName('save', at, 'video/mp4')).toBe('goalie-sim-save-2026-12-19-0905.mp4');
  expect(clipFileName('goal', at, 'video/webm;codecs=vp9')).toBe('goalie-sim-goal-2026-12-19-0905.webm');
});

test('clipCaption: shot line, outcome label in front once known', () => {
  expect(clipCaption({ speedMph: 81.6, shotType: 'wrist' }, null)).toBe('82 mph wrist shot');
  expect(clipCaption({ speedMph: 81.6, shotType: 'wrist' }, 'crossbar')).toBe('CROSSBAR · 82 mph wrist shot');
});
