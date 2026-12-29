// Tiling 2D noise and height-to-surface maps, used to build textures once at load.
//
// `hash`, `perlin` and `cells` are adapted from FastNoise Lite (https://github.com/Auburn/FastNoiseLite): made to repeat
// every `period` cells, with gradients computed instead of read from a table.
//
// MIT License
//
// Copyright(c) 2023 Jordan Peck (jordan.me2@gmail.com)
// Copyright(c) 2023 Contributors
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files(the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and / or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions :
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

const COS = Float32Array.from({ length: 256 }, (_, i) => Math.cos((i / 128) * Math.PI));
const SIN = Float32Array.from({ length: 256 }, (_, i) => Math.sin((i / 128) * Math.PI));

/** One of 256 directions for a grid point. */
function hash(seed: number, x: number, y: number, period: number): number {
  const h = Math.imul(seed ^ Math.imul(((x % period) + period) % period, 501125321) ^ Math.imul(((y % period) + period) % period, 1136930381), 0x27d4eb2d);
  return ((h ^ (h >> 15)) >>> 4) & 255;
}

/** Smooth noise, about -1 to 1, with features one unit across. */
export function perlin(x: number, y: number, period: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), dx = x - x0, dy = y - y0;
  const u = dx * dx * dx * (dx * (dx * 6 - 15) + 10), v = dy * dy * dy * (dy * (dy * 6 - 15) + 10);
  const a = hash(seed, x0, y0, period), b = hash(seed, x0 + 1, y0, period), c = hash(seed, x0, y0 + 1, period), d = hash(seed, x0 + 1, y0 + 1, period);
  const top = COS[a]! * dx + SIN[a]! * dy, low = COS[c]! * dx + SIN[c]! * (dy - 1);
  const p = top + (COS[b]! * (dx - 1) + SIN[b]! * dy - top) * u, q = low + (COS[d]! * (dx - 1) + SIN[d]! * (dy - 1) - low) * u;
  return (p + (q - p) * v) * 1.4247691104677813;
}

/** Distance to the edge of a cracked cell, 0 on the crack, up to about 1 inside. */
export function cells(x: number, y: number, period: number, seed: number): number {
  const xr = Math.round(x), yr = Math.round(y);
  let near = 1e10, next = 1e10;
  for (let xi = xr - 1; xi <= xr + 1; xi++) for (let yi = yr - 1; yi <= yr + 1; yi++) {
    const h = hash(seed, xi, yi, period), vx = xi - x + COS[h]! * 0.437, vy = yi - y + SIN[h]! * 0.437, d = vx * vx + vy * vy;
    if (d < near) { next = near; near = d; } else if (d < next) next = d;
  }
  return Math.sqrt(next) - Math.sqrt(near);
}

/** Packs a repeating height field: slope in red and green, height in blue, and a second mask in alpha. */
export function surfaceMap(size: number, bump: number, height: Float32Array, mask: Float32Array, out = new Uint8Array(size * size * 4)): Uint8Array {
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, row = y * size;
    const dx = (height[row + ((x + 1) % size)]! - height[row + ((x + size - 1) % size)]!) * bump;
    const dy = (height[((y + 1) % size) * size + x]! - height[((y + size - 1) % size) * size + x]!) * bump;
    const k = 0.5 / Math.sqrt(dx * dx + dy * dy + 1);
    out[i * 4] = byte(0.5 - dx * k); out[i * 4 + 1] = byte(0.5 - dy * k); out[i * 4 + 2] = byte(height[i]!); out[i * 4 + 3] = byte(mask[i]!);
  }
  return out;
}
