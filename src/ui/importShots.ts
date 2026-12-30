// Import shot-location data (CSV or JSON) and turn each row into a scenario: a shooter releasing from that spot.
// Coordinates are feet from center ice, x along the rink (either end; shots at the far end are flipped), y across.
import { RINK, SHOT_TYPES, type ShotType } from '../sim/config';
import { makeScenario, type Scenario } from '../sim/scenario';

export interface ImportedShot {
  x: number;
  y: number;
  type: ShotType | null;
  mph: number | null;
}

export const IMPORT_LIMITS = { bytes: 1_000_000, rows: 500 } as const;

const TYPE_WORDS: Record<string, ShotType> = {
  wrist: 'wrist', wristshot: 'wrist', wrister: 'wrist', snap: 'snap', snapshot: 'snap',
  slap: 'slap', slapshot: 'slap', backhand: 'backhand', backhander: 'backhand',
};

function typeOf(v: unknown): ShotType | null {
  if (typeof v !== 'string') return null;
  const k = v.toLowerCase().replace(/[^a-z]/g, '');
  return SHOT_TYPES.includes(k as ShotType) ? (k as ShotType) : TYPE_WORDS[k] ?? null;
}

/** One row: needs numeric x and y. Returns null to skip it (bad numbers, or behind the goal line / outside the rink). */
function row(r: Record<string, unknown>): ImportedShot | null {
  const n = (k: string) => {
    const v = r[k];
    const f = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
    return Number.isFinite(f) ? f : null;
  };
  let x = n('x') ?? n('xcoord') ?? n('x_coord');
  let y = n('y') ?? n('ycoord') ?? n('y_coord');
  if (x === null || y === null) return null;
  if (x < 0) { x = -x; y = -y; } // the other end: rotate onto this net
  if (x > RINK.goalLineX - 1 || x < 0 || Math.abs(y) > RINK.halfWidth - 1) return null;
  const mph = n('mph') ?? n('speed') ?? n('speedmph');
  return {
    x, y,
    type: typeOf(r.type ?? r.shottype ?? r.shot_type),
    mph: mph !== null && mph >= 20 && mph <= 120 ? mph : null,
  };
}

/** Split one CSV line, with "quoted, fields". */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === ';' || c === '\t') { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** Parse CSV (with a header row) or JSON (an array of objects). Returns the shots and how many rows were skipped, or an error. */
export function parseShots(text: string): { shots: ImportedShot[]; skipped: number } | string {
  if (text.length > IMPORT_LIMITS.bytes) return 'the file is larger than 1 MB';
  const src = text.trim();
  let rows: Record<string, unknown>[];
  if (src.startsWith('[') || src.startsWith('{')) {
    let raw: unknown;
    try { raw = JSON.parse(src); } catch { return 'the JSON could not be read'; }
    const arr = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { shots?: unknown }).shots) ? (raw as { shots: unknown[] }).shots : null;
    if (!arr) return 'JSON must be an array of shots (or {"shots": [...]})';
    rows = arr.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
      .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toLowerCase(), v])));
  } else {
    const lines = src.split(/\r?\n/).filter((l) => l.trim() !== '');
    if (lines.length < 2) return 'the CSV needs a header row and at least one shot';
    const head = cells(lines[0]!).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
    if (!head.includes('x') && !head.includes('xcoord') && !head.includes('x_coord')) return 'the CSV needs x and y columns';
    rows = lines.slice(1).map((l) => {
      const c = cells(l);
      return Object.fromEntries(head.map((h, i) => [h, c[i] ?? '']));
    });
  }
  const total = Math.min(rows.length, IMPORT_LIMITS.rows);
  const shots = rows.slice(0, IMPORT_LIMITS.rows).map(row).filter((s): s is ImportedShot => s !== null);
  if (shots.length === 0) return 'no usable shots (each needs x and y in front of the goal line)';
  return { shots, skipped: total - shots.length + Math.max(0, rows.length - IMPORT_LIMITS.rows) };
}

/** The scenario for one imported shot: the slot shooter, skating in to release from the spot. */
export function importedScenario(base: Scenario, s: ImportedShot): Scenario {
  return {
    ...makeScenario('slot', base.difficulty),
    goalieHeightFt: base.goalieHeightFt,
    goalieCatches: base.goalieCatches,
    level: base.level,
    release: { x: s.x, y: s.y },
    shotType: s.type,
    speedMph: s.mph,
    traffic: 'none',
    puckMotion: base.puckMotion,
    play: null,
  };
}
