import { expect, test } from 'vitest';
import type { Outcome } from '../../src/sim/sim';
import {
  CHALLENGE_VERSION, avgMs, challengeJson, cleanName, markOf, parseChallenge, planChallenge, ranked, resultLine, shownName, stopped,
} from '../../src/challenge/challenge';

// Friend challenges: a seed plans 10 shots; results travel in the link.

test('same seed, same shots; shot setup fields null', () => {
  const a = planChallenge(7, 'pro', 'college'), b = planChallenge(7, 'pro', 'college');
  expect(a).toEqual(b); expect(a).toHaveLength(10);
  for (const s of a) { expect(s.scenario.level).toBe('pro'); expect(s.scenario.speedMph).toBeNull(); expect(s.scenario.target).toBeNull(); }
  expect(a.filter((s) => s.scenario.play).map((s) => s.scenario.play!.name).sort()).toEqual(['2-on-1', 'Cross-ice pass']);
  expect(planChallenge(8, 'pro', 'college')).not.toEqual(a);
});

test('seed 1 plan is pinned', () => {
  // Changing this means existing links show different shots: bump CHALLENGE_VERSION.
  expect(planChallenge(1, 'pro', 'college').map((s) => [s.scenario.play?.name ?? s.scenario.preset, s.seed])).toMatchInlineSnapshot(`
    [
      [
        "point",
        2693262067,
      ],
      [
        "slot",
        11749833,
      ],
      [
        "oneTimer",
        2265367787,
      ],
      [
        "2-on-1",
        4213581821,
      ],
      [
        "slot",
        4159151403,
      ],
      [
        "breakaway",
        1207330352,
      ],
      [
        "point",
        2632122864,
      ],
      [
        "Cross-ice pass",
        3095568220,
      ],
      [
        "oneTimer",
        1828783984,
      ],
      [
        "slot",
        4272732017,
      ],
    ]
  `);
});

test('markOf', () => {
  expect((['save', 'goal', 'miss', 'post', 'crossbar'] as Outcome[]).map(markOf)).toEqual(['S', 'G', 'M', 'M', 'M']);
});

test('avgMs counts S and G only, no reaction = 1000', () => {
  expect(avgMs('SGMMMMMMMM', [200, null, 50, 50, 50, 50, 50, 50, 50, 50])).toBe(600);
  expect(avgMs('MMMMMMMMMM', Array(10).fill(100))).toBe(0);
});

test('stopped', () => { expect(stopped('SGMSSSSSGS')).toBe(8); });

test('cleanName', () => {
  expect(cleanName('  Sam  ')).toBe('Sam'); expect(cleanName('   ')).toBe('Player');
  expect(cleanName('<b>abcdefghijklmnopqrstuvwxyz')).toBe('<b>abcdefghijklm');
  expect(Array.from(cleanName('🏒'.repeat(20)))).toHaveLength(16);
});

test('link round trip', () => {
  const c = { seed: 12345, level: 'junior' as const, difficulty: 'pro' as const, rows: [{ name: 'Sam', r: 'SGSSMSSGSS', ms: 412 }] };
  expect(parseChallenge(challengeJson(c))).toEqual(c);
  expect((JSON.parse(challengeJson(c)) as { v: number }).v).toBe(CHALLENGE_VERSION);
});

test('parseChallenge rejects bad links', () => {
  const ok = { v: CHALLENGE_VERSION, seed: 1, level: 'pro', difficulty: 'college', rows: [{ name: 'A', r: 'SSSSSSSSSS', ms: 300 }] };
  const bad = (o: object) => parseChallenge(JSON.stringify({ ...ok, ...o }));
  expect(typeof parseChallenge('{')).toBe('string');
  expect(typeof parseChallenge('null')).toBe('string');
  expect(parseChallenge(JSON.stringify({ ...ok, v: CHALLENGE_VERSION - 1 }))).toContain('older version');
  for (const o of [{ v: CHALLENGE_VERSION + 1 }, { seed: 2 ** 33 }, { seed: 1.5 }, { level: 'nhl' }, { difficulty: 'x' }, { rows: [] }, { rows: 'x' },
    { rows: Array(9).fill(ok.rows[0]) }, { rows: [{ name: 'A', r: 'SSSSSSSSS', ms: 1 }] }, { rows: [{ name: 'A', r: 'SSSSSSSSSX', ms: 1 }] },
    { rows: [{ name: 'A'.repeat(17), r: 'SSSSSSSSSS', ms: 1 }] }, { rows: [{ name: '', r: 'SSSSSSSSSS', ms: 1 }] },
    { rows: [{ name: 'A', r: 'SSSSSSSSSS', ms: 9999 }] }, { rows: [null] }])
    expect(typeof bad(o), JSON.stringify(o)).toBe('string');
});

test('ranked and resultLine', () => {
  const sam = { name: 'Sam', r: 'SSSSSSSGGG', ms: 400 }, me = { name: 'Me', r: 'SSSSSSSSGG', ms: 500 };
  expect(resultLine([sam, me], 1)).toBe('You 8 – 7 Sam · You win');
  expect(resultLine([sam, { ...me, r: 'SSSSSSGGGG' }], 1)).toBe('You 6 – 7 Sam · You lose');
  expect(resultLine([sam, { ...sam, name: 'Me', ms: 300 }], 1)).toBe('You 7 – 7 Sam · You win');
  expect(resultLine([sam, { ...sam, name: 'Me' }], 1)).toBe('You 7 – 7 Sam · Tie');
  expect(resultLine([sam], 0)).toBe('You stopped 7 of 10');
  // A blank name is saved as "Player": the other one reads as your friend.
  expect(resultLine([{ ...sam, name: cleanName(' ') }, me], 1)).toBe('You 8 – 7 Friend · You win');
  expect(shownName('Sam')).toBe('Sam');
  const four = [sam, me, { name: 'C', r: 'SSSSSSSSSS', ms: 1 }, { name: 'D', r: 'GGGGGGGGGG', ms: 0 }];
  expect(resultLine(four, 1)).toBe("You're 2nd of 4");
  expect(ranked(four).map((x) => [x.index, x.place])).toEqual([[2, 1], [1, 2], [0, 3], [3, 4]]);
  expect(ranked([sam, { ...sam, name: 'B' }]).map((x) => x.place)).toEqual([1, 1]);
});
