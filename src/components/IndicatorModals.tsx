import { useEffect, useMemo, useRef, useState } from 'react';
import StyleControls, { type Style } from './StyleControls';

export type Indicator = { id: number; kind: 'sma' | 'ema'; period: number; style: Style; visible: boolean };

export type CatalogItem = { kind: 'sma' | 'ema'; period: number; name: string; keywords: string };

// What the search modal offers. Each entry carries sensible defaults (type + period).
export const CATALOG: CatalogItem[] = [
  { kind: 'sma', period: 20, name: 'Simple Moving Average (SMA)', keywords: 'sma moving average simple ma' },
  { kind: 'ema', period: 20, name: 'Exponential Moving Average (EMA)', keywords: 'ema moving average exponential ma' },
  { kind: 'sma', period: 50, name: 'SMA 50 · medium trend', keywords: 'sma 50 moving average ma medium' },
  { kind: 'sma', period: 200, name: 'SMA 200 · long trend', keywords: 'sma 200 moving average ma long' },
  { kind: 'ema', period: 9, name: 'EMA 9 · short trend', keywords: 'ema 9 moving average ma short' },
  { kind: 'ema', period: 21, name: 'EMA 21', keywords: 'ema 21 moving average ma' },
  { kind: 'ema', period: 50, name: 'EMA 50', keywords: 'ema 50 moving average ma' },
  { kind: 'ema', period: 200, name: 'EMA 200', keywords: 'ema 200 moving average ma' },
];

/** Modal 1: search the indicator list and pick one to add to the chart. */
export function IndicatorSearch({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (c: CatalogItem) => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    setTimeout(() => input.current?.focus(), 0);
  }, [open]);

  const results = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return CATALOG.filter((c) => terms.every((t) => `${c.name} ${c.keywords}`.toLowerCase().includes(t)));
  }, [query]);
  useEffect(() => setActive(0), [query]);

  if (!open) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && results[active]) onPick(results[active]);
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Add indicator"
        onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <input ref={input} className="modal-input" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search indicators… (e.g. SMA, EMA, moving average)" spellCheck={false} />
        <ul className="modal-list">
          {!results.length && <li className="modal-note">No matches</li>}
          {results.map((c, i) => (
            <li key={`${c.kind}${c.period}`} className={i === active ? 'active' : ''}
              onMouseEnter={() => setActive(i)} onClick={() => onPick(c)}>
              <span className="nm">{c.name}</span>
              <span className="tag">{c.kind.toUpperCase()}</span>
              <span className="cd">period {c.period}</span>
            </li>
          ))}
        </ul>
        <div className="modal-foot">↑↓ to navigate · Enter to add · Esc to close</div>
      </div>
    </div>
  );
}

/** Modal 2: customise one specific indicator (type, period, colour, thickness). */
export function IndicatorSettings({
  indicators,
  editId,
  onSelect,
  onAdd,
  crossOn,
  onChange,
  onCross,
  onDelete,
  onClose,
}: {
  indicators: Indicator[];
  editId: number | null;
  onSelect: (id: number) => void;
  onAdd: () => void;
  crossOn: boolean;
  onChange: (patch: Partial<Indicator>) => void;
  onCross: (v: boolean) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const ind = indicators.find((i) => i.id === editId) ?? null;
  useEffect(() => {
    if (!ind) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ind, onClose]);

  if (!ind) return null;

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal modal-sm" role="dialog" aria-modal="true" aria-label="Indicator settings"
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title">Moving averages</div>
        <div className="set-tabs">
          {indicators.map((i) => (
            <button key={i.id} type="button" className={i.id === ind.id ? 'on' : ''} onClick={() => onSelect(i.id)}>
              <i style={{ background: i.style.color }} />{i.kind.toUpperCase()} {i.period}
            </button>
          ))}
          <button type="button" className="set-add" onClick={onAdd} title="Add another moving average">+ Add MA</button>
        </div>
        <div className="set-body">
          <label className="set-row">
            Type
            <select value={ind.kind} onChange={(e) => onChange({ kind: e.target.value as 'sma' | 'ema' })}>
              <option value="sma">Simple (SMA)</option>
              <option value="ema">Exponential (EMA)</option>
            </select>
          </label>
          <label className="set-row">
            Period
            <input type="number" min={1} max={1000} value={ind.period}
              onChange={(e) => onChange({ period: Math.min(1000, Math.max(1, Math.floor(Number(e.target.value)) || 1)) })} />
          </label>
          <div className="set-row">
            Colour &amp; thickness
            <StyleControls style={ind.style} onChange={(style) => onChange({ style })} />
          </div>
          <label className="set-row set-check">
            <input type="checkbox" checked={crossOn} onChange={(e) => onCross(e.target.checked)} />
            Mark crossovers (fastest × slowest MA)
          </label>
        </div>
        <div className="set-foot">
          <button type="button" className="btn-danger" onClick={onDelete}>Remove</button>
          <button type="button" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
