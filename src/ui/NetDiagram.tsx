import { LOOK } from '../render/look';
import { NET } from '../sim/config';
import { useStore } from './store';

/** The net seen from behind the goalie: glove side (-y) on the left. Click to pick a point. */
export function NetDiagram({ y, z, width = 200, onPick, guess }: {
  y: number | null; z: number | null; width?: number; onPick?: (y: number, z: number) => void;
  /** A second marker (shot-reading guess), drawn as a ring. */
  guess?: { y: number; z: number } | null;
}) {
  const pal = LOOK.colorModes[useStore((s) => s.settings.a11y.colorMode)];
  const pad = 1.2; // ft shown around the frame
  const names = 18; // px under the ice line for the two sides' names, clear of the puck
  const w = NET.halfWidth * 2 + pad * 2, h = NET.height + pad;
  const sx = width / w;
  const height = h * sx;
  const X = (yy: number) => (yy + NET.halfWidth + pad) * sx;
  const Y = (zz: number) => height - zz * sx;
  let mesh = '';
  for (let i = 1; i < 12; i++) mesh += `M ${X(-NET.halfWidth + i / 2)} ${Y(NET.height)} V ${height} `;
  for (let i = 1; i < 8; i++) mesh += `M ${X(-NET.halfWidth)} ${Y(i / 2)} H ${X(NET.halfWidth)} `;
  const click = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onPick) return;
    const r = e.currentTarget.getBoundingClientRect();
    const py = (e.clientX - r.left) / sx - NET.halfWidth - pad;
    const pz = (r.bottom - names - e.clientY) / sx;
    onPick(Math.round(py * 20) / 20, Math.round(Math.max(0.1, pz) * 20) / 20);
  };
  return (
    <svg width={width} height={height + names} viewBox={`0 0 ${width} ${height + names}`} onClick={click} style={{ display: 'block', margin: '0 auto', cursor: onPick ? 'crosshair' : 'default' }} role="img" aria-label="Net, seen from behind the goalie">
      <rect x={0} y={0} width={width} height={height} fill="var(--field)" />
      <path d={`M ${X(-NET.halfWidth)} ${height} V ${Y(NET.height)} H ${X(NET.halfWidth)} V ${height} Z`} fill="#1b2938" />
      <path d={mesh} stroke="rgba(223, 242, 255, 0.13)" strokeWidth={1} />
      <path d={`M 0 ${height} H ${width}`} stroke="var(--line-strong)" strokeWidth={1} />
      <path d={`M ${X(-NET.halfWidth)} ${height} V ${Y(NET.height)} H ${X(NET.halfWidth)} V ${height}`} fill="none" stroke="#e0303d" strokeWidth={4} strokeLinejoin="round" />
      <text x={X(-NET.halfWidth)} y={height + names - 3} fontSize={11} fontWeight={600} fill="var(--soft)">glove</text>
      <text x={X(NET.halfWidth)} y={height + names - 3} fontSize={11} fontWeight={600} fill="var(--soft)" textAnchor="end">blocker</text>
      {guess && <circle cx={X(guess.y)} cy={Y(Math.min(guess.z, h))} r={7} fill="none" stroke={pal.guess} strokeWidth={2.5} data-testid="guess-marker" />}
      {y !== null && z !== null && <circle cx={X(y)} cy={Y(Math.min(z, h))} r={5.5} fill={pal.puck} stroke="#050505" strokeWidth={2.5} />}
    </svg>
  );
}

export function describeSpot(y: number, z: number): string {
  if (Math.abs(y) > NET.halfWidth) return y < 0 ? 'wide, glove side' : 'wide, blocker side';
  if (z > NET.height) return 'over the bar';
  const v = z < 1 ? 'low' : z < 2.6 ? 'middle' : 'high';
  const h = Math.abs(y) < 0.9 ? 'center' : y < 0 ? 'glove side' : 'blocker side';
  return `${v}, ${h}`;
}
