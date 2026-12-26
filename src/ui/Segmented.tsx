import css from './app.module.css';

export function Segmented<T extends string | number>({ value, options, onChange, small }: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  small?: boolean;
}) {
  return (
    <>
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          className={small ? (v === value ? css.smallOn : css.small) : v === value ? css.segOn : css.seg}
          aria-pressed={v === value}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </>
  );
}

export const PRESETS = [['point', 'Point'], ['slot', 'Slot'], ['breakaway', 'Breakaway'], ['oneTimer', 'One-timer']] as const;
export const PRESET_LABEL = Object.fromEntries(PRESETS) as Record<(typeof PRESETS)[number][0], string>;
export const DIFFS = [['youth', 'Youth'], ['junior', 'Junior'], ['college', 'College'], ['pro', 'Pro']] as const;
export const LEVEL_OPTIONS = [['youth', 'Youth'], ['junior', 'Junior'], ['pro', 'Pro']] as const;
export const SPEEDS = [[1, '1x'], [0.5, '0.5x'], [0.25, '0.25x']] as const;
