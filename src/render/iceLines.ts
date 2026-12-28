import { RINK } from '../sim/config';

/** The rink's painted lines in GLSL, smooth at any distance: how much red and blue paint is at `Q` (sim feet), and the distance to the crease edge. */
export const ICE_LINES = `
  // Exact box-filtered line: stays smooth when thinner than a pixel. a = signed distance to the line's centre, h = half width.
  float line(float a, float h) { float w = max(fwidth(a) * 1.2, 1e-4); return clamp((a + h) / w + 0.5, 0.0, 1.0) - clamp((a - h) / w + 0.5, 0.0, 1.0); }
  float fill(float d) { return clamp(0.5 - d / max(fwidth(d) * 1.2, 1e-4), 0.0, 1.0); }
  void icePaint(vec2 Q, out float red, out float blue, out float cr) {
    vec2 B = abs(Q);
    red = line(Q.x, 0.5) + line(B.x - ${RINK.goalLineX.toFixed(1)}, ${RINK.goalLineHalfWidth.toFixed(4)});
    vec2 c = vec2(B.x - 69.0, B.y - 22.0);
    red += line(length(c) - 14.915, 0.085) + fill(length(c) - 1.0) + fill(length(vec2(B.x - 20.0, c.y)) - 1.0);
    red += line(abs(c.x) - 2.8, 0.09) * line(abs(c.y) - 16.0, 1.0);
    red += line(B.y - 11.0 - (B.x - 89.0) * 3.0 / 11.0, 0.09) * step(89.0, B.x);
    cr = max(max(length(vec2(B.x - 89.0, Q.y)) - 6.0, B.y - 4.0), B.x - 89.0);
    red += line(cr - 0.085, 0.085) * step(B.x, 89.0);
    blue = line(B.x - ${RINK.blueLineX.toFixed(1)}, 0.5) + line(length(Q) - 14.915, 0.085) + line(length(Q) - 11.0, 0.4) + fill(length(Q) - 0.5);
  }`;
