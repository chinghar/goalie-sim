#!/usr/bin/env node
// Real game data tool (local only; the browser never calls the NHL endpoint).
//
//   node scripts/games.mjs fetch --season 20232024   regular season: the top 200 games by drama
//   node scripts/games.mjs fetch --playoffs 20232024 every playoff game (with series game numbers)
//   node scripts/games.mjs fetch --date 2024-01-15   every game of one day (also sets latest.json)
//   node scripts/games.mjs review                    list problems to fix before publishing
//   node scripts/games.mjs reprocess                 re-process the games in the index (uses the cache)
//
// Raw responses are cached in .cache/nhl/ (gitignored). Output goes to src/realgames/data/:
// index.json, games/<id>.json, latest.json. Exclude a game with data/game-overrides.json: { "2023020673": { "exclude": true } }
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, args, get, isMain, player, readJSON, writeJSON } from './nhl.mjs';
import { SHOT } from './shootouts.mjs';

const OUT = join(ROOT, 'src/realgames/data');
const OVERRIDES = join(ROOT, 'data/game-overrides.json');
const TOP_REGULAR = 32; // regular-season games kept per curated season (all playoff games are kept)
const CURATED_SEASON = '20232024'; // reprocess trims this season's regular games to the top TOP_REGULAR by drama; --date games are never trimmed

// Same orders as SHOT_TYPES (src/sim/config.ts), TAGS and RESULTS (src/realgames/types.ts); a test checks them.
const SHOT_TYPES = ['wrist', 'snap', 'slap', 'backhand'];
const TAGS = ['rush', 'cycle', 'faceoff', 'rebound'];
const RESULTS = ['goal', 'save', 'miss'];
const FACED = { goal: 'goal', 'shot-on-goal': 'save', 'missed-shot': 'miss' };
const flipZone = (z) => (z === 'O' ? 'D' : z === 'D' ? 'O' : z);

const secs = (mmss) => { const [m, s] = mmss.split(':').map(Number); return m * 60 + s; };
const periodStart = (n, otLength) => (n <= 3 ? (n - 1) * 1200 : 3600 + (n - 4) * otLength);
const sortedPlays = (pbp) => pbp.plays.filter((p) => p.periodDescriptor?.periodType !== 'SO').sort((a, b) => a.sortOrder - b.sortOrder);

/** Rotate rink coordinates so the defended net is at +x (sign +1 when it already is). */
export const rotate = (x, y, defendingSideSign) => ({ x: x * defendingSideSign, y: y * defendingSideSign });

/**
 * situationCode digits: away goalie, away skaters, home skaters, home goalie. Strength has the defender's skaters first.
 * Situation compares skaters after taking off the extra attacker of a pulled opposing goalie; a penalty shot (a side
 * with no skaters) is even. So 5v6 with the net empty is EV, 4v6 is still a PK, and 0v1 is not a PK.
 */
export function strengthOf(situationCode, defendingTeam) {
  const [aG, aS, hS, hG] = situationCode.split('').map(Number);
  const [g, us, them, oppG] = defendingTeam === 'home' ? [hG, hS, aS, aG] : [aG, aS, hS, hG];
  const adj = them - (oppG === 0 ? 1 : 0);
  const situation = us === 0 || them === 0 || us === adj ? 'EV' : us > adj ? 'PP' : 'PK';
  return { strength: `${us}v${them}`, situation, ourGoalie: g === 1 };
}

/** Tag of the shot at plays[i] (plays in sort order, one period at a time) by the shooting team. */
export function tagShot(plays, i, team) {
  const shot = plays[i];
  const at = secs(shot.timeInPeriod);
  let rush = false;
  for (let j = i - 1; j >= 0; j--) {
    const p = plays[j], dt = at - secs(p.timeInPeriod);
    if (p.periodDescriptor.number !== shot.periodDescriptor.number || dt > 6) break;
    const d = p.details ?? {};
    if (p.typeDescKey === 'stoppage') break;
    if ((p.typeDescKey === 'shot-on-goal' || p.typeDescKey === 'missed-shot') && d.eventOwnerTeamId === team && dt <= 3) return 'rebound';
    const zone = d.zoneCode && d.eventOwnerTeamId ? (d.eventOwnerTeamId === team ? d.zoneCode : flipZone(d.zoneCode)) : null;
    if (p.typeDescKey === 'faceoff' && zone === 'O' && dt <= 5) return 'faceoff';
    if (zone === 'N' || zone === 'D') rush = true;
  }
  return rush ? 'rush' : 'cycle';
}

/** Clusters of shots (gap <= 30 s, same period) cut so no segment is longer than 60 s. Shots are one goalie's, in order. */
export function buildSegments(shots, otLength = 1200) {
  const segs = [];
  for (let i = 0; i < shots.length; i++) {
    const first = i;
    const pStart = periodStart(shots[i].period, otLength), pEnd = pStart + (shots[i].period <= 3 ? 1200 : otLength);
    const floor = Math.max(pStart, segs.at(-1)?.end ?? 0);
    let start = Math.max(shots[i].t - 5, floor);
    while (i + 1 < shots.length && shots[i + 1].period === shots[i].period && shots[i + 1].t - shots[i].t <= 30 && shots[i + 1].t - start <= 60) i++;
    const end = Math.min(Math.max(shots[i].t, start + 15), pEnd);
    // Near the period end start earlier, but never before the previous segment's end: no overlap beats the 15 s minimum.
    if (end - start < 15) start = Math.max(floor, end - 15);
    segs.push({ start, end, first, last: i });
  }
  return segs;
}

/** Goals in sort order as { side, period, secs } (home or away). */
function goalList(pbp) {
  return sortedPlays(pbp).filter((p) => p.typeDescKey === 'goal').map((p) => ({ home: p.details.eventOwnerTeamId === pbp.homeTeam.id, period: p.periodDescriptor.number, at: secs(p.timeInPeriod) }));
}

/** 2 x lead changes + ties + 2 x goals in the last 5 minutes (or OT) + 3 for OT + 5 for a Game 7. */
export function gameDrama(pbp, seriesGame) {
  let home = 0, away = 0, leader = 0, changes = 0, ties = 0, late = 0;
  for (const g of goalList(pbp)) {
    if (g.home) home++; else away++;
    const lead = Math.sign(home - away);
    if (lead === 0) ties++;
    else { if (leader && lead !== leader) changes++; leader = lead; }
    if (g.period >= 4 || (g.period === 3 && g.at >= 900)) late++;
  }
  const ot = sortedPlays(pbp).some((p) => p.periodDescriptor.periodType === 'OT');
  return 2 * changes + ties + 2 * late + (ot ? 3 : 0) + (seriesGame === 7 ? 5 : 0);
}

const teamInfo = (t) => ({ abbrev: t.abbrev, name: `${t.placeName.default} ${t.commonName.default}` });

/** One game as the shots faced by each goalie, plus segments. playerLookup(id) may be async. */
export async function processGame(pbp, landing, playerLookup) {
  const homeId = pbp.homeTeam.id;
  const playoff = pbp.gameType === 3;
  const otLength = playoff ? 1200 : 300;
  const plays = sortedPlays(pbp);
  const sideOf = (teamId) => (teamId === homeId ? 'home' : 'away');
  const other = (side) => (side === 'home' ? 'away' : 'home');
  const timeOf = (p) => periodStart(p.periodDescriptor.number, otLength) + secs(p.timeInPeriod);
  const score = { home: 0, away: 0 };
  const netRecs = { home: [], away: [] }; // { i, id }: which goalie was in net, per defending side
  const faced = [];
  const skipped = [];

  plays.forEach((p, i) => {
    if (!FACED[p.typeDescKey]) return;
    const d = p.details ?? {};
    const shooterSide = sideOf(d.eventOwnerTeamId), us = other(shooterSide);
    const before = { us: score[us], them: score[shooterSide] };
    if (p.typeDescKey === 'goal') score[shooterSide]++;
    const st = strengthOf(p.situationCode, us);
    if (d.goalieInNetId) netRecs[us].push({ i, id: d.goalieInNetId });
    if (!st.ourGoalie) return;
    const label = `P${p.periodDescriptor.number} ${p.timeInPeriod}`;
    const shooterId = d.shootingPlayerId ?? d.scoringPlayerId;
    if (d.xCoord == null || d.yCoord == null) { skipped.push(`${label}: no location`); return; }
    if (!shooterId) { skipped.push(`${label}: no shooter`); return; }
    if (!d.goalieInNetId) { skipped.push(`${label}: no goalie in net`); return; }
    if (p.homeTeamDefendingSide !== 'right' && p.homeTeamDefendingSide !== 'left') { skipped.push(`${label}: no defending side`); return; }
    faced.push({ p, i, us, before, st, shooterId });
  });

  const lookups = new Map();
  const who = async (id) => { if (!lookups.has(id)) lookups.set(id, await playerLookup(id)); return lookups.get(id); };
  const byGoalie = new Map();
  const players = {}; // each shooter once, by id
  const r1 = (v) => Math.round(v * 10) / 10;
  for (const f of faced) {
    const { p, i, us, before, st } = f, d = p.details;
    const homeSign = p.homeTeamDefendingSide === 'right' ? 1 : -1;
    const { x, y } = rotate(d.xCoord, d.yCoord, us === 'home' ? homeSign : -homeSign);
    const result = FACED[p.typeDescKey];
    if (!byGoalie.has(d.goalieInNetId)) byGoalie.set(d.goalieInNetId, { goalie: await who(d.goalieInNetId), team: us, shots: [], events: [] });
    players[f.shooterId] ??= await who(f.shooterId);
    byGoalie.get(d.goalieInNetId).shots.push({
      t: timeOf(p), period: p.periodDescriptor.number, shooter: f.shooterId, x: r1(x), y: r1(y),
      type: SHOT[d.shotType] ?? 'wrist', rawType: (d.shotType ?? null) === (SHOT[d.shotType] ?? 'wrist') ? null : d.shotType ?? null, result, missReason: result === 'miss' ? d.reason ?? null : null,
      tag: tagShot(plays, i, d.eventOwnerTeamId), strength: st.strength, situation: st.situation, score: before,
      clip: result === 'goal' ? d.highlightClipSharingUrl ?? null : null,
    });
  }

  // Events for each goalie: the one in net at that point (the last seen, else the first seen).
  const goalieAt = (side, i) => { const r = netRecs[side]; return (r.findLast((x) => x.i < i) ?? r[0])?.id; };
  // blocked-shot's eventOwnerTeamId is the shooting team (checked on real games), so the shot was at `side`'s goalie when owner is the opponent.
  const prevZone = { home: null, away: null }; // the opposing team's view of the last zoned event
  plays.forEach((p, i) => {
    const d = p.details ?? {};
    if (!d.zoneCode || !d.eventOwnerTeamId) return;
    const owner = sideOf(d.eventOwnerTeamId);
    for (const side of ['home', 'away']) {
      const opp = other(side);
      const oppZone = owner === opp ? d.zoneCode : flipZone(d.zoneCode);
      const kind = p.typeDescKey === 'blocked-shot' && owner === opp ? 'blocked'
        : p.typeDescKey === 'faceoff' && oppZone === 'O' ? 'faceoff'
        : oppZone === 'O' && prevZone[side] === 'N' ? 'entry' : null;
      prevZone[side] = oppZone;
      const g = kind && byGoalie.get(goalieAt(side, i));
      if (g) g.events.push({ t: timeOf(p), kind });
    }
  });

  const goalies = [...byGoalie.values()];
  const segments = goalies.flatMap((g) => buildSegments(g.shots, otLength).map((s, n) => ({ id: `${pbp.id}-${g.goalie.id}-${n}`, goalieId: g.goalie.id, ...s })));
  return {
    id: pbp.id, season: String(pbp.season), date: pbp.gameDate, playoff, seriesGame: landing?.seriesStatus?.gameNumberOfSeries ?? null, otLength,
    home: teamInfo(pbp.homeTeam), away: teamInfo(pbp.awayTeam), goalies, players, segments, skipped,
  };
}

/** The small browse record of a game: segment metadata and each segment's shot mix. */
export function summarize(game, drama = 0) {
  const byId = new Map(game.goalies.map((g) => [g.goalie.id, g]));
  return {
    id: game.id, season: game.season, date: game.date, playoff: game.playoff, game7: game.seriesGame === 7,
    ot: game.goalies.some((g) => g.shots.some((s) => s.period >= 4)), drama, home: game.home, away: game.away,
    goalies: game.goalies.map((g) => ({ id: g.goalie.id, name: g.goalie.name, team: g.team, shots: g.shots.length })),
    segments: game.segments.map((s) => {
      const shots = byId.get(s.goalieId).shots.slice(s.first, s.last + 1);
      return {
        id: s.id, goalieId: s.goalieId, start: s.start, period: shots[0].period, situation: shots[0].situation,
        goals: shots.filter((x) => x.result === 'goal').length, otWinner: shots.some((x) => x.result === 'goal' && x.period >= 4),
        shots: shots.map((x) => [x.x, x.y, SHOT_TYPES.indexOf(x.type), TAGS.indexOf(x.tag), RESULTS.indexOf(x.result)]),
      };
    }),
  };
}

/** Problems worth a look before a game is published. */
export function problems(game) {
  const out = game.skipped.map((s) => `skipped ${s}`);
  if (!game.goalies.length) out.push('no goalie shots');
  for (const g of game.goalies) {
    // A few real shots come from the far end (about 1.6%, never goals); many means the rotation is wrong.
    const far = g.shots.filter((s) => s.x < -10).length;
    if (far > g.shots.length * 0.25) out.push(`${g.goalie.name}: ${far} of ${g.shots.length} shots from the far end (rotation?)`);
    for (const s of g.shots) if (s.x > 100 || Math.abs(s.y) > 42.5 || (s.result === 'goal' && s.x < -10)) out.push(`${g.goalie.name} t=${s.t}: odd location (${s.x}, ${s.y})`);
  }
  return out;
}

// ---- command line ----

const allGameIds = async (gameType, from, to) => {
  const found = [];
  let date = from;
  while (date && date <= to) {
    const wk = await get(`/schedule/${date}`);
    for (const day of wk.gameWeek) for (const g of day.games) if (g.gameType === gameType && ['OFF', 'FINAL'].includes(g.gameState)) found.push(g.id);
    date = wk.nextStartDate;
  }
  return found;
};

const loadPbp = (id) => get(`/gamecenter/${id}/play-by-play`);
// The landing endpoint has no series info; the schedule does (seriesStatus.gameNumberOfSeries).
async function loadLanding(pbp) {
  if (pbp.gameType !== 3) return null;
  const wk = await get(`/schedule/${pbp.gameDate}`);
  const g = wk.gameWeek.flatMap((d) => d.games).find((x) => x.id === pbp.id);
  return { seriesStatus: g?.seriesStatus ?? null };
}

async function build(id) {
  const pbp = await loadPbp(id);
  const landing = await loadLanding(pbp);
  const game = await processGame(pbp, landing, player);
  return { game, drama: gameDrama(pbp, game.seriesGame) };
}

const excluded = (id) => readJSON(OVERRIDES, {})[id]?.exclude;

/** Writes game files and merges their records into the index (by id). */
export function save(built, latestDate, dir = OUT) {
  const kept = built.filter((b) => !excluded(b.game.id));
  for (const b of kept) writeJSON(join(dir, 'games'), `${b.game.id}.json`, b.game);
  const ids = new Set(kept.map((b) => b.game.id));
  const index = [...readJSON(join(dir, 'index.json'), []).filter((g) => !ids.has(g.id) && !excluded(g.id)), ...kept.map((b) => summarize(b.game, b.drama))]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  writeJSON(dir, 'index.json', index);
  // a --date run sets it; any other run moves it forward to the newest game date, never back
  const dates = [readJSON(join(dir, 'latest.json'), {}).date, index[index.length - 1]?.date].filter(Boolean);
  writeJSON(dir, 'latest.json', { date: latestDate ?? dates.sort().at(-1) ?? null });
  return index;
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === 'fetch' && args.season) {
    const y = Number(args.season.slice(0, 4));
    const first = await get(`/schedule/${y}-10-01`);
    const ids = await allGameIds(2, first.regularSeasonStartDate, first.regularSeasonEndDate);
    console.log(`${ids.length} regular season games; ranking by drama`);
    const ranked = [];
    for (const id of ids) {
      const pbp = await loadPbp(id);
      ranked.push({ id, drama: gameDrama(pbp, null) });
    }
    const top = ranked.sort((a, b) => b.drama - a.drama || a.id - b.id).slice(0, TOP_REGULAR);
    const built = [];
    for (const t of top) built.push(await build(t.id));
    console.log(`wrote ${save(built).length} games in the index`);
  } else if (cmd === 'fetch' && args.playoffs) {
    const y = Number(args.playoffs.slice(0, 4));
    const first = await get(`/schedule/${y + 1}-04-01`);
    const ids = await allGameIds(3, `${y + 1}-04-01`, first.playoffEndDate ?? `${y + 1}-06-30`);
    console.log(`${ids.length} playoff games`);
    const built = [];
    for (const id of ids) built.push(await build(id));
    console.log(`wrote ${save(built).length} games in the index`);
  } else if (cmd === 'fetch' && args.date) {
    const wk = await get(`/schedule/${args.date}`);
    const ids = wk.gameWeek.filter((d) => d.date === args.date).flatMap((d) => d.games).filter((g) => ['OFF', 'FINAL'].includes(g.gameState)).map((g) => g.id);
    console.log(`${ids.length} games on ${args.date}`);
    const built = [];
    for (const id of ids) built.push(await build(id));
    console.log(`wrote ${save(built, args.date).length} games in the index`);
  } else if (cmd === 'review') {
    let flagged = 0;
    for (const file of readdirSync(join(OUT, 'games'))) {
      const g = readJSON(join(OUT, 'games', file), null);
      const p = problems(g);
      console.log(`${g.id} ${g.date} ${g.away.abbrev}@${g.home.abbrev} segments ${g.segments.length}${p.length ? '  !! ' + p.join('; ') : ''}`);
      if (p.length) flagged++;
    }
    console.log(`${flagged} games flagged. Exclude with data/game-overrides.json, then run reprocess.`);
  } else if (cmd === 'reprocess') {
    const index = readJSON(join(OUT, 'index.json'), []);
    const reg = index.filter((g) => g.season === CURATED_SEASON && !g.playoff).sort((a, b) => b.drama - a.drama || a.id - b.id);
    const drop = new Set(reg.slice(TOP_REGULAR).map((g) => g.id));
    for (const id of drop) rmSync(join(OUT, 'games', `${id}.json`), { force: true });
    const keep = index.filter((g) => !drop.has(g.id));
    writeJSON(OUT, 'index.json', keep);
    const built = [];
    for (const g of keep) built.push(await build(g.id));
    for (const g of keep) if (excluded(g.id)) rmSync(join(OUT, 'games', `${g.id}.json`), { force: true });
    console.log(`reprocessed ${save(built).length} games`);
  } else {
    console.log('usage: node scripts/games.mjs fetch --season 20232024 | --playoffs 20232024 | --date YYYY-MM-DD, or review, or reprocess');
  }
}

if (isMain(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
