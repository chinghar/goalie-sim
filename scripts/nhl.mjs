// Shared helpers for the NHL data scripts (local only; the browser never calls the NHL endpoint).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache/nhl');
const API = 'https://api-web.nhle.com/v1';
const DELAY_MS = 700; // rate limit between uncached requests

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const args = {};
for (let i = 3; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) args[process.argv[i].slice(2)] = process.argv[i + 1];

export async function get(path) {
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

const players = new Map();
export async function player(id) {
  if (!players.has(id)) {
    const p = await get(`/player/${id}/landing`);
    players.set(id, { id, name: `${p.firstName.default} ${p.lastName.default}`, number: p.sweaterNumber ?? null, hand: p.shootsCatches === 'R' ? 'R' : p.shootsCatches === 'L' ? 'L' : null });
  }
  return players.get(id);
}

export const readJSON = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d);
export const writeJSON = (dir, name, data) => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), JSON.stringify(data) + '\n'); };

/** True when the importing module is the script being run. */
export const isMain = (importMetaUrl) => importMetaUrl === pathToFileURL(process.argv[1]).href;
