// Project lint (no extra dependencies): enforces the rules in CLAUDE.md that tsc can't.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const errors = [];
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
});
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const lineOf = (src, idx) => src.slice(0, idx).split('\n').length;

// 1. src/sim is pure: only relative sim imports, no browser APIs, no nondeterministic or built-in trig calls.
const SIM_BANNED = [
  /\bMath\.(random|sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|pow|exp|expm1|log|log2|log10|log1p|hypot|cbrt)\b/,
  /\bDate\b/, /\bperformance\b/, /\bwindow\b/, /\bdocument\b/, /\bnavigator\b/, /\blocalStorage\b/,
  /\brequestAnimationFrame\b/, /\bAudioContext\b/, /\bsetTimeout\b/, /\bsetInterval\b/, /\*\*/,
];
// src/realgames, src/shootout and src/fullgame (CLAUDE.md Layout: no browser APIs) get the same checks; their data .json files are not scanned.
for (const dir of ['src/sim', 'src/realgames', 'src/shootout', 'src/fullgame', 'src/challenge']) {
  const sim = dir === 'src/sim';
  // Outside sim, Date arithmetic on a given time is fine (the clock is passed in); reading the clock is not.
  const banned = sim ? SIM_BANNED : SIM_BANNED.map((re) => (re.source === '\\bDate\\b' ? /\bDate\.now\b/ : re));
  for (const file of walk(dir)) {
    const src = stripComments(readFileSync(file, 'utf8'));
    for (const m of src.matchAll(/(?:import|export)[^;]*?from\s+['"]([^'"]+)['"]/g)) {
      if (!m[1].startsWith('./') && (sim || !m[1].startsWith('../'))) errors.push(`${file}:${lineOf(src, m.index)} ${dir} may only import relative project files, found '${m[1]}'`);
    }
    src.split('\n').forEach((line, i) => {
      for (const re of banned) if (re.test(line)) errors.push(`${file}:${i + 1} banned in ${dir}: ${re}`);
    });
  }
}

// 2. No allocation inside useFrame callbacks in the render loop.
const FRAME_BANNED = [/\bnew\s+[A-Z]/, /\.clone\(/, /\[\s*\]/, /=\s*\[/, /\.\.\./, /\.(map|filter|slice|concat)\(/, /`/];
for (const file of walk('src')) {
  const src = stripComments(readFileSync(file, 'utf8'));
  for (const m of src.matchAll(/useFrame\(/g)) {
    let depth = 0, end = m.index + 'useFrame'.length;
    for (; end < src.length; end++) {
      if (src[end] === '(') depth++;
      else if (src[end] === ')' && --depth === 0) break;
    }
    const body = src.slice(m.index, end);
    const start = lineOf(src, m.index);
    body.split('\n').forEach((line, i) => {
      for (const re of FRAME_BANNED) if (re.test(line)) errors.push(`${file}:${start + i} allocation in useFrame: ${re}`);
    });
  }
}

// 3. No stray console.log in shipped code.
for (const file of walk('src')) {
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (/console\.log\(/.test(line)) errors.push(`${file}:${i + 1} console.log`);
  });
}

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} lint error(s)`);
  process.exit(1);
}
console.log('lint: ok');
