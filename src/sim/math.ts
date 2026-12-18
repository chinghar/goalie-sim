// Deterministic math. Built-in trig can differ between JS engines, so the sim uses
// these polynomial versions. Only + - * / and Math.sqrt (IEEE correctly rounded) are used.

export const PI = 3.141592653589793;
export const TWO_PI = 6.283185307179586;
export const HALF_PI = 1.5707963267948966;

export function dsin(x: number): number {
  let r = x - TWO_PI * Math.floor((x + PI) / TWO_PI); // [-PI, PI)
  if (r > HALF_PI) r = PI - r;
  else if (r < -HALF_PI) r = -PI - r;
  const r2 = r * r;
  // Taylor series to r^15: error < 1e-9 on [-PI/2, PI/2].
  return (
    r *
    (1 +
      r2 *
        (-1 / 6 +
          r2 *
            (1 / 120 +
              r2 *
                (-1 / 5040 +
                  r2 * (1 / 362880 + r2 * (-1 / 39916800 + r2 * (1 / 6227020800 + r2 * (-1 / 1307674368000))))))))
  );
}

export function dcos(x: number): number {
  return dsin(x + HALF_PI);
}

function atanUnit(t: number): number {
  // |t| <= 1. Two half-angle reductions bring |u| below tan(PI/16) ~ 0.199.
  let u = t / (1 + Math.sqrt(1 + t * t));
  u = u / (1 + Math.sqrt(1 + u * u));
  const u2 = u * u;
  let s = 0;
  for (let k = 19; k >= 1; k -= 2) s = 1 / k - u2 * s;
  // s = 1 - u2/3 + u2^2/5 - ... (alternating via Horner on 1/k)
  return 4 * u * s;
}

export function datan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ax = x < 0 ? -x : x;
  const ay = y < 0 ? -y : y;
  let a = ay <= ax ? atanUnit(ay / ax) : HALF_PI - atanUnit(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Move `cur` toward `target` by at most `maxStep`. */
export function approach(cur: number, target: number, maxStep: number): number {
  const d = target - cur;
  if (d > maxStep) return cur + maxStep;
  if (d < -maxStep) return cur - maxStep;
  return target;
}

/** e^x by (1 + x/65536)^65536: sixteen squarings, relative error under 0.03% for |x| < 6. */
export function dexp(x: number): number {
  let r = 1 + x / 65536;
  for (let i = 0; i < 16; i++) r *= r;
  return r;
}
