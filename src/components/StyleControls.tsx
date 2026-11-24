export type Style = { color: string; width: number };

export const PALETTE = ['#2563eb', '#f59e0b', '#ef4444', '#10b981', '#8b5cf6', '#ec4899', '#14b8a6', '#64748b'];
export const WIDTHS = [1, 2, 3, 4, 5];

/** The one place where colour + thickness are edited: used by indicators and by drawn lines. */
export default function StyleControls({ style, onChange }: { style: Style; onChange: (s: Style) => void }) {
  return (
    <div className="sc">
      <div className="sc-sw">
        {PALETTE.map((c) => (
          <button key={c} type="button" className={`sw${c === style.color ? ' on' : ''}`} style={{ background: c }}
            aria-label={`Colour ${c}`} onClick={() => onChange({ ...style, color: c })} />
        ))}
        <input type="color" value={style.color} aria-label="Custom colour"
          onChange={(e) => onChange({ ...style, color: e.target.value })} />
      </div>
      <div className="sc-w" role="group" aria-label="Thickness">
        {WIDTHS.map((w) => (
          <button key={w} type="button" className={w === style.width ? 'on' : ''} title={`${w}px`}
            onClick={() => onChange({ ...style, width: w })}>
            <i style={{ height: w }} />
          </button>
        ))}
      </div>
    </div>
  );
}
