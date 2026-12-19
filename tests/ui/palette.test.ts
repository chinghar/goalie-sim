import { expect, test } from 'vitest';
import { LOOK } from '../../src/render/look';
import type { ColorMode } from '../../src/ui/bindings';

type M = readonly (readonly number[])[];
// Machado 2009, severity 1.0, linear RGB.
const PROT: M = [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]];
const DEUT: M = [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]];
const TRIT: M = [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]];

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function lab(hex: string, m: M | null): number[] {
  let c = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  if (m) c = m.map((r) => Math.min(1, Math.max(0, r[0] * c[0] + r[1] * c[1] + r[2] * c[2])));
  const [r, g, b] = c;
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
const dE = (a: string, b: string, m: M | null) => Math.hypot(...lab(a, m).map((v, i) => v - lab(b, m)[i]));

const MATS: Record<ColorMode, (M | null)[]> = { standard: [null], redGreen: [PROT, DEUT], blueYellow: [TRIT] };

for (const mode of Object.keys(MATS) as ColorMode[]) {
  test(`palette ${mode}: pairs stay apart (dE76 >= 20)`, () => {
    const p = LOOK.colorModes[mode];
    const pairs = [[p.suggested, p.actual], [p.save, p.goal], [p.guess, p.puck], [p.zone[0], p.zone[2]]];
    for (const m of MATS[mode]) for (const [a, b] of pairs) expect(dE(a, b, m)).toBeGreaterThanOrEqual(20);
  });
}
