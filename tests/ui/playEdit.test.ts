import { describe, expect, it } from 'vitest';
import { validatePlay, type Play } from '../../src/sim/play';
import { PLAY_PRESET_IDS, PLAY_PRESETS } from '../../src/sim/plays';
import { addSkater, blankPlay, decodeShare, encodeShare, mirrorPlay, remixPlay, removeSkater } from '../../src/ui/playEdit';

const valid = (p: Play | null) => p !== null && typeof validatePlay(p) !== 'string';

describe('play editing', () => {
  it('share links round-trip and reject damaged or hostile data', () => {
    const play = structuredClone(PLAY_PRESETS.powerPlay);
    play.name = 'PP · ünïcode';
    const hash = encodeShare({ play, shot: { shotType: 'slap', speedMph: 90, target: { y: -2, z: 3 }, puckMotion: 'knuckle' }, seed: 42 });
    const back = decodeShare('#' + hash);
    expect(back).toEqual({ play: validatePlay(play), shot: { shotType: 'slap', speedMph: 90, target: { y: -2, z: 3 }, puckMotion: 'knuckle' }, seed: 42 });
    expect(decodeShare('')).toBeNull();
    expect(decodeShare('#other=1')).toBeNull();
    expect(decodeShare('#s=%%%')).toBeTypeOf('string');
    expect(decodeShare('#s=' + 'A'.repeat(30000))).toBeTypeOf('string');
    const bad = encodeShare({ play: { ...play, carrier: 'nobody' }, shot: { shotType: null, speedMph: null, target: null, puckMotion: null }, seed: null });
    expect(decodeShare(bad)).toBeTypeOf('string');
    // Out-of-range shot fields fall back to defaults instead of passing through.
    const raw = 's=' + btoa(JSON.stringify({ v: 1, play, shot: { shotType: 'laser', speedMph: 1e9, target: { y: 99, z: 1 } }, seed: -5 })).replace(/=+$/, '');
    expect(decodeShare(raw)).toMatchObject({ shot: { shotType: null, speedMph: null, target: null, puckMotion: null }, seed: null });
  });

  it('mirror flips across the ice and twice is the original', () => {
    const p = PLAY_PRESETS.shootout;
    const m = mirrorPlay(p);
    expect(m.skaters[0]!.path[1]!.y).toBe(-p.skaters[0]!.path[1]!.y);
    expect(mirrorPlay(m)).toEqual(p);
  });

  it('remix, add and remove keep every template valid', () => {
    let s = 1;
    const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (const id of PLAY_PRESET_IDS) {
      const p = PLAY_PRESETS[id];
      expect(valid(remixPlay(p, rand)), id).toBe(true);
      expect(valid(addSkater(p, 'def')), id).toBe(true);
      for (const k of p.skaters) {
        const r = removeSkater(p, k.id);
        if (r) expect(valid(r), `${id} -${k.id}`).toBe(true);
      }
    }
    expect(removeSkater(blankPlay(), 'A1')).toBeNull();
    let full: Play | null = blankPlay();
    for (let i = 0; i < 9; i++) full = addSkater(full!, 'att');
    expect(full!.skaters.length).toBe(10);
    expect(addSkater(full!, 'def')).toBeNull();
  });
});
