import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/pbp-small.json';
import { SHOT_TYPES } from '../../src/sim/config';
import { RESULTS, TAGS } from '../../src/realgames/types';
import { buildSegments, gameDrama, problems, processGame, rotate, save, strengthOf, summarize } from '../../scripts/games.mjs';

const lookup = (id: number) => ({ id, name: `P${id}`, number: null, hand: 'R' as const });
const game = await processGame(fixture, null, lookup);
const home = game.goalies[0];

describe('real game processing', () => {
  it('rotate puts the defended net at +89 in both periods', () => {
    expect(rotate(-80, 5, -1)).toEqual({ x: 80, y: -5 });
    expect(home.shots.find((s) => s.result === 'goal')!.x).toBeGreaterThan(60);
    expect(home.shots.find((s) => s.rawType === 'tip-in')!.x).toBeGreaterThan(60);
  });

  it("strengthOf reads situation codes from the defender's side", () => {
    expect(strengthOf('1451', 'home')).toEqual({ strength: '5v4', situation: 'PP', ourGoalie: true });
    expect(strengthOf('1451', 'away')).toMatchObject({ strength: '4v5', situation: 'PK', ourGoalie: true });
    expect(strengthOf('1550', 'home').ourGoalie).toBe(false);
    expect(strengthOf('1551', 'home').situation).toBe('EV');
    // Opposing goalie pulled: 5v6 is even strength, 4v6 is still a penalty kill, 6v5 for the pulling side's shots stays EV.
    expect(strengthOf('0651', 'home')).toMatchObject({ strength: '5v6', situation: 'EV' });
    expect(strengthOf('0641', 'home')).toMatchObject({ strength: '4v6', situation: 'PK' });
    expect(strengthOf('1560', 'away')).toMatchObject({ strength: '5v6', situation: 'EV' });
    // Penalty shot: 0 skaters v 1 is not a PK or PP.
    expect(strengthOf('1011', 'home')).toMatchObject({ strength: '1v0', situation: 'EV' });
    expect(strengthOf('1101', 'home')).toMatchObject({ strength: '0v1', situation: 'EV' });
  });

  it('tags rebound, faceoff, rush and cycle', () => {
    expect(home.shots.slice(0, 4).map((s) => s.tag)).toEqual(['rush', 'rebound', 'faceoff', 'cycle']);
  });

  it('skips empty-net and location-less shots and lists them in problems', () => {
    const all = game.goalies.flatMap((g) => g.shots);
    expect(all).toHaveLength(16); // 18 away shot events minus the empty-net goal and the shot with no xCoord
    expect(problems(game).some((p) => p.includes('no location'))).toBe(true);
  });

  it('records score, clip, strength and event types', () => {
    const goal = home.shots.find((s) => s.result === 'goal')!;
    expect(goal).toMatchObject({ clip: 'https://example.test/clip/goal-1', score: { us: 0, them: 0 }, type: 'backhand', shooter: 804 });
    expect(game.players[804]).toMatchObject({ id: 804, name: 'P804' });
    expect(home.shots.filter((s) => s.rawType === 'wrist')).toEqual([]); // same as type: stored as null
    expect(home.shots.find((s) => s.rawType === 'tip-in')).toMatchObject({ type: 'wrist', score: { us: 0, them: 2 } });
    expect(home.shots.find((s) => s.strength === '5v4')!.situation).toBe('PP');
    expect(home.shots.find((s) => s.result === 'miss')!.missReason).toBe('wide-left');
    expect(home.events.map((e) => e.kind)).toContain('blocked');
    expect(home.events.map((e) => e.kind)).toContain('entry');
  });

  it('splits shots by goalie in net', () => {
    expect(game.goalies).toHaveLength(2);
    expect(game.goalies[1].goalie.id).toBe(222);
    expect(game.goalies[1].shots.every((s) => s.t >= 1500)).toBe(true);
    expect(home.shots.every((s) => s.t < 1500)).toBe(true);
  });

  it('segments are 15-60 s and never cross goalies', () => {
    expect(game.segments.length).toBeGreaterThan(game.goalies.length);
    for (const seg of game.segments) {
      expect(seg.end - seg.start).toBeGreaterThanOrEqual(15);
      expect(seg.end - seg.start).toBeLessThanOrEqual(60);
      const g = game.goalies.find((x) => x.goalie.id === seg.goalieId)!;
      expect(seg.id.startsWith(`${game.id}-${seg.goalieId}-`)).toBe(true);
      expect(g.shots[seg.first].t).toBeGreaterThanOrEqual(seg.start);
      expect(g.shots[seg.last].t).toBeLessThanOrEqual(seg.end);
    }
    // the 100 s cluster of six shots in period 3 is split in two
    expect(game.segments.filter((s) => s.goalieId === 222 && game.goalies[1].shots[s.first].period === 3)).toHaveLength(2);
  });

  it('gameDrama counts lead changes, late goals, OT and Game 7', () => {
    const goal = (team: number, period: number, timeInPeriod: string, periodType = 'REG') => ({ typeDescKey: 'goal', sortOrder: 0, periodDescriptor: { number: period, periodType }, timeInPeriod, details: { eventOwnerTeamId: team } });
    const plays = [
      goal(10, 1, '05:00'), // home leads
      goal(8, 2, '05:00'), // tie
      goal(8, 2, '10:00'), // lead change
      goal(10, 3, '10:00'), // tie
      goal(10, 3, '18:00'), // lead change, late
      goal(8, 3, '19:30'), // tie, late
      goal(10, 4, '02:00', 'OT'), // OT winner
    ].map((p, i) => ({ ...p, sortOrder: i }));
    // lead changes 2, ties 3, late goals 3 (two late in the 3rd plus the OT goal), OT 3, Game 7 5
    expect(gameDrama({ homeTeam: { id: 10 }, awayTeam: { id: 8 }, plays }, 7)).toBe(2 * 2 + 3 + 2 * 3 + 3 + 5);
    expect(gameDrama({ homeTeam: { id: 10 }, awayTeam: { id: 8 }, plays: plays.slice(0, 1) }, null)).toBe(0);
  });

  it('summarize keeps the real mix of results', () => {
    const idx = summarize(game, 12);
    expect(idx).toMatchObject({ id: game.id, drama: 12, game7: false, ot: false, home: { abbrev: 'HOM' } });
    expect(idx.goalies.map((g) => g.shots)).toEqual(game.goalies.map((g) => g.shots.length));
    for (const seg of idx.segments) {
      const full = game.segments.find((s) => s.id === seg.id)!;
      const gg = game.goalies.find((g) => g.goalie.id === full.goalieId)!;
      const shots = gg.shots.slice(full.first, full.last + 1);
      expect(seg.shots.map((s) => RESULTS[s[4]])).toEqual(shots.map((s) => s.result));
      expect(seg.shots.map((s) => TAGS[s[3]])).toEqual(shots.map((s) => s.tag));
      expect(seg.shots.map((s) => SHOT_TYPES[s[2]])).toEqual(shots.map((s) => s.type));
      expect(seg.goals).toBe(shots.filter((s) => s.result === 'goal').length);
    }
  });

  const otPbp = (gameType: number, period: number) => ({
    ...fixture, gameType,
    plays: [{ eventId: 1, periodDescriptor: { number: period, periodType: 'OT' }, timeInPeriod: '01:30', situationCode: '1551', homeTeamDefendingSide: 'right', typeDescKey: 'goal', sortOrder: 1,
      details: { xCoord: 80, yCoord: 0, zoneCode: 'O', shotType: 'wrist', scoringPlayerId: 804, goalieInNetId: 111, eventOwnerTeamId: 8 } }],
  });

  it('OT game time: regular season OT is 300 s, playoff OT 1200 s, and the OT goal marks otWinner', async () => {
    const reg = await processGame(otPbp(2, 4), null, lookup);
    expect(reg).toMatchObject({ otLength: 300, playoff: false });
    expect(reg.goalies[0].shots[0].t).toBe(3600 + 90);
    const po = await processGame(otPbp(3, 5), null, lookup);
    expect(po).toMatchObject({ otLength: 1200, playoff: true });
    expect(po.goalies[0].shots[0].t).toBe(3600 + 1200 + 90);
    const idx = summarize(reg);
    expect(idx.ot).toBe(true);
    expect(idx.segments[0].otWinner).toBe(true);
    expect(summarize(game).segments.some((s) => s.otWinner)).toBe(false);
  });

  it('segments stay inside the period, and never overlap after a split', () => {
    const nearEnd = buildSegments([{ t: 1195, period: 1 }]);
    expect(nearEnd[0]).toMatchObject({ start: 1185, end: 1200 });
    const split = buildSegments([100, 130, 155, 158].map((t) => ({ t, period: 1 })));
    expect(split).toHaveLength(2);
    expect(split[1].start).toBeGreaterThanOrEqual(split[0].end);
  });

  it('segments near a period end never overlap and stay within 60 s', () => {
    const segs = buildSegments([1140, 1150, 1170, 1194, 1199].map((t) => ({ t, period: 1 })));
    expect(segs).toHaveLength(2);
    for (const [i, s] of segs.entries()) {
      expect(s.end - s.start).toBeLessThanOrEqual(60);
      expect(s.end).toBeLessThanOrEqual(1200);
      if (i) expect(s.start).toBeGreaterThanOrEqual(segs[i - 1].end);
    }
    expect(segs[1]).toMatchObject({ start: 1194, end: 1200 }); // short, because no overlap wins
  });

  it('skips shots with no homeTeamDefendingSide', async () => {
    const plays = fixture.plays.map((p) => (p.timeInPeriod === '00:44' ? { ...p, homeTeamDefendingSide: undefined } : p));
    const g = await processGame({ ...fixture, plays }, null, lookup);
    expect(g.goalies.flatMap((x) => x.shots)).toHaveLength(15);
    expect(problems(g).some((p) => p.includes('no defending side'))).toBe(true);
  });

  it('flags a goalie whose shots mostly come from the far end, but not a few long shots', () => {
    const shot = (x: number) => ({ t: 1, period: 1, x, y: 0, result: 'save' });
    const mk = (xs: number[]) => ({ skipped: [], goalies: [{ goalie: { name: 'G' }, shots: xs.map(shot) }] }) as unknown as Parameters<typeof problems>[0];
    expect(problems(mk([50, 60, 70, 80, 90, 80, 70, 60, 50, -90]))).toEqual([]);
    expect(problems(mk([-50, -60, -70, 80]))).toHaveLength(1);
  });

  it('latest.json: a --date run sets it; other runs only move it forward', () => {
    const dir = mkdtempSync(join(tmpdir(), 'games-'));
    const built = [{ game, drama: 1 }]; // game date 2024-01-15
    const latest = () => JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8')).date;
    save(built, undefined, dir);
    expect(latest()).toBe('2024-01-15'); // none yet: newest game date
    save(built, '2024-03-01', dir);
    save(built, undefined, dir);
    expect(latest()).toBe('2024-03-01'); // a later date is kept
    save(built, '2024-01-10', dir);
    expect(latest()).toBe('2024-01-10'); // --date sets it, even backwards
    save([{ game: { ...game, id: 99, date: '2024-02-01' }, drama: 1 }], undefined, dir);
    expect(latest()).toBe('2024-02-01'); // a newer game in the index moves it forward
  });
});
