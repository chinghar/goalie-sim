import { GEAR_PALETTE, GEAR_SLOTS, gearColors, type GearKey, type GearSetting } from '../render/look';
import css from './app.module.css';
import { GEAR_PRESETS, type GearPresetId } from './gearPresets';
import { Segmented } from './Segmented';
import { useStore } from './store';

// Gear designer (loaded on demand from Settings): original preset designs, one colour per slot, and a front-view preview.
const PRESET_NAMES: Record<GearPresetId, string> = {
  classic: 'Classic', midnight: 'Midnight', sunrise: 'Sunrise', forest: 'Forest',
  vintage: 'Vintage', nordic: 'Nordic', crimson: 'Crimson',
};
const SLOT_NAMES: Record<(typeof GEAR_SLOTS)[number], string> = {
  main: 'Main colour', trim: 'Trim', accent: 'Accent', mask: 'Mask', jersey: 'Chest',
};
const PAD_STYLES = [['plain', 'Plain'], ['stripes', 'Stripes'], ['vintage', 'Vintage'], ['chevron', 'Chevron'], ['split', 'Split']] as const;
const MASK_STYLES = [['solid', 'Solid'], ['stripes', 'Stripes'], ['flames', 'Flames'], ['bolts', 'Bolts'], ['vintage', 'Vintage']] as const;
const KEYS = Object.keys(GEAR_PALETTE) as GearKey[];
const title = (k: string) => k[0]!.toUpperCase() + k.slice(1);
const same = (a: GearSetting, b: GearSetting) => (Object.keys(a) as (keyof GearSetting)[]).every((k) => a[k] === b[k]);

function Preview({ gear }: { gear: GearSetting }) {
  const c = gearColors(gear);
  const pad = (x: number) => (
    <g key={x}>
      <rect data-slot="main" x={x} y={70} width={34} height={66} rx={7} fill={c.main} />
      <rect x={x + 3} y={92} width={28} height={10} rx={4} fill={c.trim} />
      <rect x={x + 3} y={128} width={28} height={6} rx={2} fill={c.accent} />
      {c.padStyle === 'stripes' && <><rect x={x} y={78} width={34} height={4} fill={c.accent} /><rect x={x} y={112} width={34} height={4} fill={c.accent} /></>}
      {c.padStyle === 'vintage' && <>
        <rect x={x + 8} y={73} width={2} height={54} fill={c.trim} />
        <rect x={x + 16} y={73} width={2} height={54} fill={c.trim} />
        <rect x={x + 24} y={73} width={2} height={54} fill={c.trim} />
        <rect x={x + 2} y={84} width={30} height={3} fill={c.accent} />
        <rect x={x + 2} y={110} width={30} height={3} fill={c.accent} />
      </>}
      {c.padStyle === 'chevron' && <>
        <polygon points={`${x + 3},84 ${x + 17},92 ${x + 31},84 ${x + 31},89 ${x + 17},97 ${x + 3},89`} fill={c.accent} />
        <polygon points={`${x + 3},106 ${x + 17},114 ${x + 31},106 ${x + 31},110 ${x + 17},118 ${x + 3},110`} fill={c.trim} />
      </>}
      {c.padStyle === 'split' && <>
        <rect x={x + 17} y={70} width={17} height={66} rx={4} fill={c.accent} />
        <rect x={x + 16} y={70} width={2.5} height={66} fill={c.trim} />
      </>}
    </g>
  );
  return (
    <svg data-testid="gear-preview" viewBox="0 0 160 140" width="100%" height={150} role="img" aria-label="Gear preview"
      style={{ display: 'block', margin: '6px 0', background: 'var(--field)', borderRadius: 'var(--radius)' }}>
      <rect x={48} y={30} width={64} height={46} rx={12} fill={c.jersey} />
      <rect x={48} y={66} width={64} height={8} rx={3} fill={c.accent} />
      <ellipse cx={80} cy={18} rx={14} ry={15} fill={c.mask} />
      <rect x={78} y={3} width={4} height={10} fill={c.accent} />
      {c.maskStyle === 'stripes' && <><rect x={73} y={4} width={2.5} height={9} fill={c.accent} /><rect x={84.5} y={4} width={2.5} height={9} fill={c.accent} /></>}
      {c.maskStyle === 'flames' && <><polygon points="66,18 72,12 70,22" fill={c.accent} /><polygon points="94,18 88,12 90,22" fill={c.accent} /></>}
      {c.maskStyle === 'bolts' && <><polyline points="67,13 71,18 68,20 72,25" fill="none" stroke={c.accent} strokeWidth={2} /><polyline points="93,13 89,18 92,20 88,25" fill="none" stroke={c.accent} strokeWidth={2} /></>}
      {c.maskStyle === 'vintage' && <rect x={70} y={27} width={20} height={3.5} rx={1.5} fill={c.accent} />}
      {[14, 20, 26].map((y) => <line key={y} x1={70} y1={y} x2={90} y2={y} stroke={c.dark} strokeWidth={1.5} />)}
      {pad(44)}{pad(82)}
      <rect data-slot="main" x={14} y={40} width={26} height={30} rx={5} fill={c.main} />
      <rect x={20} y={46} width={14} height={18} rx={3} fill={c.trim} />
      <rect x={14} y={68} width={26} height={6} rx={2} fill={c.accent} />
      <rect x={120} y={42} width={28} height={24} rx={4} fill={c.trim} />
      <circle data-slot="main" cx={134} cy={50} r={9} fill={c.main} />
      <rect x={122} y={64} width={24} height={8} rx={3} fill={c.accent} />
    </svg>
  );
}

export function GearPanel() {
  const gear = useStore((s) => s.settings.gear);
  const setSettings = useStore((s) => s.setSettings);
  const set = useStore((s) => s.set);
  const put = (p: Partial<GearSetting>) => setSettings({ gear: { ...gear, ...p } });
  return (
    <div className={css.sheet} data-testid="gear-panel">
      <h2>Gear</h2>
      <p className={css.note}>Colour your pads, glove, blocker, mask and chest. Original designs only.</p>
      <Preview gear={gear} />
      <div className={css.segs}>
        {(Object.keys(GEAR_PRESETS) as GearPresetId[]).map((id) => (
          <button key={id} type="button" className={css.seg} aria-pressed={same(gear, GEAR_PRESETS[id])}
            onClick={() => setSettings({ gear: { ...GEAR_PRESETS[id] } })}>{PRESET_NAMES[id]}</button>
        ))}
      </div>
      {GEAR_SLOTS.map((slot) => (
        <div key={slot} role="group" aria-label={SLOT_NAMES[slot]} style={{ marginTop: 10 }}>
          <div className={css.label}>{SLOT_NAMES[slot]}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
            {KEYS.map((k) => (
              <button key={k} type="button" aria-label={title(k)} title={title(k)} aria-pressed={gear[slot] === k}
                onClick={() => put({ [slot]: k })}
                style={{ width: 26, height: 26, padding: 0, borderRadius: 6, background: GEAR_PALETTE[k], cursor: 'pointer',
                  border: gear[slot] === k ? '3px solid #fff' : '1px solid var(--line-strong)', boxShadow: gear[slot] === k ? '0 0 0 2px var(--ink) inset' : undefined }} />
            ))}
          </div>
        </div>
      ))}
      <div className={css.row}>
        <span className={css.label}>Pads</span>
        <Segmented value={gear.padStyle} options={PAD_STYLES} onChange={(v) => put({ padStyle: v })} />
      </div>
      <div className={css.row}>
        <span className={css.label}>Mask</span>
        <Segmented value={gear.maskStyle} options={MASK_STYLES} onChange={(v) => put({ maskStyle: v })} />
      </div>
      <div className={css.sheetBack}><button type="button" className={css.secondary} data-back onClick={() => set({ panel: 'settings' })}>Back</button></div>
    </div>
  );
}
