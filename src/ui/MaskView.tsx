import { LOOK } from '../render/look';
import css from './app.module.css';
import { maskShown } from './mask';
import { useStore } from './store';

const M = LOOK.mask;

/** Out-of-focus cage bars and mask rim over the goalie camera; a static SVG, the middle stays clear. */
export function MaskView() {
  const shown = useStore(maskShown);
  if (!shown) return null;
  return (
    <svg data-testid="mask-view" className={css.mask} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <radialGradient id="mask-rim" cx="0.5" cy="0.5" r="0.5">
          <stop offset={M.rimStart} stopColor={M.rimColor} stopOpacity={0} />
          <stop offset={1} stopColor={M.rimColor} stopOpacity={M.rimOpacity * 0.6} />
        </radialGradient>
        <linearGradient id="mask-chin" x1="0" y1="0" x2="0" y2="1">
          <stop offset={M.chinStart} stopColor={M.rimColor} stopOpacity={0} />
          <stop offset={1} stopColor={M.rimColor} stopOpacity={M.rimOpacity} />
        </linearGradient>
        <filter id="mask-blur" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation={M.blur} />
        </filter>
      </defs>
      <rect x={0} y={0} width={100} height={100} fill="url(#mask-rim)" />
      <rect x={0} y={0} width={100} height={100} fill="url(#mask-chin)" />
      <g filter="url(#mask-blur)" stroke={M.barColor} strokeOpacity={M.barOpacity} strokeWidth={M.barWidth} strokeLinecap="round">
        {M.bars.map(([x1, y1, x2, y2]) => (
          <line key={`${x1},${y1},${x2},${y2}`} x1={x1 * 100} y1={y1 * 100} x2={x2 * 100} y2={y2 * 100} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
    </svg>
  );
}
