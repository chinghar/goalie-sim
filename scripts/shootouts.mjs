#!/usr/bin/env node
// Daily Shootout data tool (local only; the browser never calls the NHL endpoint).
//
//   node scripts/shootouts.mjs fetch --season 20232024   fetch shootouts of a regular season, process, write data
//   node scripts/shootouts.mjs review                    list shootouts and flag problems to fix before publishing
//   node scripts/shootouts.mjs reprocess                 re-apply overrides (uses the cache)
//   node scripts/shootouts.mjs schedule --from 2026-12-17 --weeks 8
//                                                         queue daily shootouts (themed days), offseason included
//
// Raw responses are cached in .cache/nhl/ (gitignored). Processed data goes to src/shootout/data/.
// Fixes: data/shootout-overrides.json, e.g. { "2023020673": { "exclude": true } } or
//        { "2023020673": { "attempts": { "2": { "shotType": "wrist" } } } }
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache/nhl');
const OUT = join(ROOT, 'src/shootout/data');
const OVERRIDES = join(ROOT, 'data/shootout-overrides.json');
const API = 'https://api-web.nhle.com/v1';
const DELAY_MS = 700; // rate limit between uncached requests
const MAX_GAMES = 300;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = {};
for (let i = 3; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) args[process.argv[i].slice(2)] = process.argv[i + 1];

async function get(path) {
  const file = join(CACHE, path.replace(/[^a-z0-9]+/gi, '_') + '.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  await sleep(DELAY_MS);
  const res = await fetch(API + path, { headers: { 'User-Agent': 'goalie-sim-data-script' } });
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  const data = await res.json();
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, JSON.stringify(data));
  return data;
}

const SHOT = { wrist: 'wrist', snap: 'snap', slap: 'slap', backhand: 'backhand', 'wrap-around': 'backhand', 'between-legs': 'backhand', cradle: 'backhand', poke: 'wrist', bat: 'wrist', 'tip-in': 'wrist', deflected: 'wrist' };
const RESULT = { goal: 'goal', 'shot-on-goal': 'save', 'missed-shot': 'miss', 'failed-shot-attempt': 'failed' };

/** Shootout game ids of a regular season, from the weekly schedule. */
async function seasonGames(season) {
  const first = await get(`/schedule/${season.slice(0, 4)}-10-01`);
  let date = first.regularSeasonStartDate;
  const end = first.regularSeasonEndDate;
  const ids = [];
  while (date && date <= end && ids.length < MAX_GAMES) {
    const wk = await get(`/schedule/${date}`);
    for (const day of wk.gameWeek) {
      for (const g of day.games) {
        if (g.gameType === 2 && g.gameOutcome?.lastPeriodType === 'SO') ids.push({ id: g.id, date: day.date });
      }
    }
    date = wk.nextStartDate;
  }
  return ids.slice(0, MAX_GAMES);
}

const players = new Map();
async function player(id) {
  if (!players.has(id)) {
    const p = await get(`/player/${id}/landing`);
    players.set(id, { id, name: `${p.firstName.default} ${p.lastName.default}`, number: p.sweaterNumber ?? null, hand: p.shootsCatches === 'R' ? 'R' : p.shootsCatches === 'L' ? 'L' : null });
  }
  return players.get(id);
}

/** One processed shootout: attempts in order, rotated onto the net at x = +89. */
async function processGame({ id, date }) {
  const g = await get(`/gamecenter/${id}/play-by-play`);
  const team = (t) => ({ abbrev: t.abbrev, name: `${t.placeName.default} ${t.commonName.default}` });
  const side = (teamId) => (teamId === g.homeTeam.id ? 'home' : 'away');
  const attempts = [];
  for (const p of [...g.plays].sort((a, b) => a.sortOrder - b.sortOrder)) {
    if (p.periodDescriptor?.periodType !== 'SO' || !RESULT[p.typeDescKey]) continue;
    const d = p.details ?? {};
    const shooterId = d.shootingPlayerId ?? d.scoringPlayerId;
    if (!shooterId) continue;
    let x = d.xCoord ?? 80, y = d.yCoord ?? 0;
    if (x < 0) { x = -x; y = -y; }
    attempts.push({
      team: side(d.eventOwnerTeamId),
      shooter: await player(shooterId),
      goalie: d.goalieInNetId ? await player(d.goalieInNetId) : null,
      shotType: SHOT[d.shotType] ?? null,
      rawShotType: d.shotType ?? null,
      x, y,
      result: RESULT[p.typeDescKey],
      missReason: d.reason ?? null,
    });
  }
  return { id, season: String(g.season), date, home: team(g.homeTeam), away: team(g.awayTeam), attempts };
}

function applyOverrides(list) {
  const ov = existsSync(OVERRIDES) ? JSON.parse(readFileSync(OVERRIDES, 'utf8')) : {};
  return list.filter((s) => !ov[s.id]?.exclude).map((s) => {
    const a = ov[s.id]?.attempts ?? {};
    return { ...s, attempts: s.attempts.map((t, i) => ({ ...t, ...a[i] })) };
  });
}

/** Problems worth a look before a shootout is published. */
function problems(s) {
  const out = [];
  const home = s.attempts.filter((a) => a.team === 'home'), away = s.attempts.filter((a) => a.team === 'away');
  // Shootouts often end early (one side can't catch up), so 2+2 is real; fewer than that is not.
  if (home.length < 2 || away.length < 2) out.push(`only ${home.length}+${away.length} attempts`);
  if (Math.abs(home.length - away.length) > 1) out.push('attempt counts differ by more than 1');
  for (const [i, a] of s.attempts.entries()) {
    if (!a.shooter.hand) out.push(`#${i} ${a.shooter.name}: no handedness`);
    if (a.result !== 'failed' && !a.shotType) out.push(`#${i}: unknown shot type ${a.rawShotType}`);
    if (a.x > 89 || a.x < 40) out.push(`#${i}: odd location x=${a.x}`);
  }
  if (!away.some((a) => a.goalie)) out.push('no goalie recorded for the home net');
  return out;
}

const readJSON = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d);
const write = (name, data) => { mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, name), JSON.stringify(data) + '\n'); };

// Themed days by UTC weekday (0 = Sunday). Each picks shootouts that fit, else any.
const THEMES = [
  { day: 1, name: 'Marathon Monday', test: (s) => s.attempts.length > 6 },
  { day: 3, name: 'Backhand Wednesday', test: (s) => s.attempts.some((a) => a.team === 'away' && a.shotType === 'backhand') },
  { day: 5, name: 'Goalie Duel Friday', test: (s) => s.attempts.filter((a) => a.result === 'goal').length <= 2 },
];

async function main() {
  const cmd = process.argv[2];
  if (cmd === 'fetch') {
    const season = args.season ?? '20232024';
    const games = await seasonGames(season);
    console.log(`${games.length} shootouts in ${season}`);
    const list = [];
    for (const g of games) {
      try { list.push(await processGame(g)); } catch (e) { console.warn(`skip ${g.id}: ${e.message}`); }
      if (list.length % 20 === 0) console.log(`  ${list.length}/${games.length}`);
    }
    const prev = readJSON(join(OUT, 'shootouts.json'), []).filter((s) => s.season !== season);
    const all = applyOverrides([...prev, ...list]).sort((a, b) => a.date.localeCompare(b.date));
    write('shootouts.json', all);
    console.log(`wrote ${all.length} shootouts`);
  } else if (cmd === 'review') {
    const all = readJSON(join(OUT, 'shootouts.json'), []);
    let flagged = 0;
    for (const s of all) {
      const p = problems(s);
      const goals = s.attempts.filter((a) => a.result === 'goal').length;
      console.log(`${s.id} ${s.date} ${s.away.abbrev}@${s.home.abbrev} attempts ${s.attempts.length} goals ${goals}${p.length ? '  !! ' + p.join('; ') : ''}`);
      if (p.length) flagged++;
    }
    console.log(`${all.length} shootouts, ${flagged} flagged (left out of the schedule). Fix with data/shootout-overrides.json, then run reprocess.`);
  } else if (cmd === 'reprocess') {
    const all = readJSON(join(OUT, 'shootouts.json'), []);
    const list = [];
    for (const s of all) list.push(await processGame({ id: s.id, date: s.date }));
    write('shootouts.json', applyOverrides(list));
    console.log(`reprocessed ${list.length}`);
  } else if (cmd === 'schedule') {
    const all = readJSON(join(OUT, 'shootouts.json'), []).filter((s) => problems(s).length === 0);
    if (!all.length) throw new Error('no publishable shootouts: run fetch and review first');
    const sched = readJSON(join(OUT, 'schedule.json'), { days: {} });
    const from = new Date((args.from ?? new Date().toISOString().slice(0, 10)) + 'T00:00:00Z');
    const weeks = Number(args.weeks ?? 8);
    const recent = Object.values(sched.days).slice(-60).map((d) => d.id);
    let added = 0;
    for (let i = 0; i < weeks * 7; i++) {
      const day = new Date(from.getTime() + i * 86400000).toISOString().slice(0, 10);
      if (sched.days[day]) continue;
      const theme = THEMES.find((t) => t.day === new Date(day + 'T00:00:00Z').getUTCDay()) ?? null;
      // Prefer shootouts not used in the last 60 days; themed days prefer ones that fit. Offseason days are queued the same way.
      const pool = all.filter((s) => !recent.includes(s.id));
      const fits = theme ? pool.filter(theme.test) : pool;
      const pickFrom = fits.length ? fits : pool.length ? pool : all;
      const s = pickFrom[(i * 7919) % pickFrom.length];
      sched.days[day] = { id: s.id, theme: theme && fits.length ? theme.name : null };
      recent.push(s.id);
      if (recent.length > 60) recent.shift();
      added++;
    }
    sched.days = Object.fromEntries(Object.entries(sched.days).sort(([a], [b]) => a.localeCompare(b)));
    write('schedule.json', sched);
    const days = Object.keys(sched.days);
    console.log(`queued ${added} days; schedule runs ${days[0]} to ${days[days.length - 1]}`);
  } else {
    console.log('usage: node scripts/shootouts.mjs fetch|review|reprocess|schedule [--season 20232024] [--from YYYY-MM-DD --weeks 8]');
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
