import { useEffect, useMemo, useRef, useState } from 'react';
import StyleControls, { type Style } from './StyleControls';
import { POWER_DEFAULTS, type PowerSettings } from '../lib/candlePatterns';
import { STRUCT_DEFAULTS, STRUCT_SWING_LIMITS, type StructSettings } from '../lib/marketStructure';
import { MARK_DEFAULTS, MARK_LIMITS, type MarkSettings } from '../lib/candleMarks';

export type Indicator = { id: number; kind: 'sma' | 'ema'; period: number; style: Style; visible: boolean };

export type CatalogItem = { kind: 'sma' | 'ema' | 'sr'; period: number; name: string; keywords: string };

// What the search modal offers. Each entry carries sensible defaults (type + period).
export const CATALOG: CatalogItem[] = [
  { kind: 'sr', period: 0, name: 'Auto Support & Resistance', keywords: 'support resistance sr levels auto pivot' },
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
              <span className="tag">{c.kind === 'sr' ? 'S/R' : c.kind.toUpperCase()}</span>
              <span className="cd">{c.kind === 'sr' ? 'auto' : `period ${c.period}`}</span>
            </li>
          ))}
        </ul>
        <div className="modal-foot">↑↓ to navigate · Enter to add · Esc to close</div>
      </div>
    </div>
  );
}

// Number box that lets the text be emptied while typing; only valid in-range values reach `onChange`.
export function NumField({ value, min, max, step = 1, onChange }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input type="number" min={min} max={max} step={step} value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value !== '' && Number.isFinite(n) && n >= min && n <= max) onChange(n);
      }}
      onBlur={() => setDraft(null)} />
  );
}

/** Modal: customise the Power Candles indicator (size of the candle, tail limit, signals, colours). */
export function PowerCandleSettings({
  open,
  settings,
  onApply,
  onClose,
}: {
  open: boolean;
  settings: PowerSettings;
  onApply: (s: PowerSettings) => void;
  onClose: () => void;
}) {
  // Edits stay in a draft until Apply is pressed; Cancel / Esc / clicking outside throws them away.
  const [s, setDraft] = useState(settings);
  useEffect(() => { if (open) setDraft(settings); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const onChange = (patch: Partial<PowerSettings>) => setDraft((d) => ({ ...d, ...patch }));
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal modal-sm" role="dialog" aria-modal="true" aria-label="Power Candles settings"
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title">Power Candles</div>
        <div className="set-body">
          <label className="set-row" title="Body must be at least this many times the average body">
            Min body size (× average)
            <NumField value={s.bodyMult} min={0.5} max={20} step={0.1} onChange={(bodyMult) => onChange({ bodyMult })} />
          </label>
          <label className="set-row" title="Each tail may be at most this % of the candle's full high-low range. 100 = tails don't matter">
            Max tail size (% of range, 100 = ignore)
            <NumField value={s.maxTail} min={0} max={100} step={1} onChange={(maxTail) => onChange({ maxTail })} />
          </label>
          <label className="set-row" title="Candles used to work out the average body">
            Average over (candles)
            <NumField value={s.avgBars} min={2} max={200} onChange={(avgBars) => onChange({ avgBars: Math.floor(avgBars) })} />
          </label>
          <label className="set-row set-check">
            <input type="checkbox" checked={s.showBuy} onChange={(e) => onChange({ showBuy: e.target.checked })} />
            Show buy signals
            <input type="color" value={s.buyColor} onChange={(e) => onChange({ buyColor: e.target.value })} />
          </label>
          <label className="set-row set-check">
            <input type="checkbox" checked={s.showSell} onChange={(e) => onChange({ showSell: e.target.checked })} />
            Show sell signals
            <input type="color" value={s.sellColor} onChange={(e) => onChange({ sellColor: e.target.value })} />
          </label>
          <label className="set-row set-check">
            <input type="checkbox" checked={s.labels} onChange={(e) => onChange({ labels: e.target.checked })} />
            Show BUY / SELL text
          </label>
        </div>
        <div className="set-foot">
          <button type="button" onClick={() => onChange({ ...POWER_DEFAULTS })}>Reset</button>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" onClick={() => { onApply(s); onClose(); }}>Apply</button>
        </div>
      </div>
    </div>
  );
}

/** Modal: customise Candle Marks (a mark on every Nth candle). */
export function CandleMarkSettings({
  open,
  settings,
  onApply,
  onClose,
}: {
  open: boolean;
  settings: MarkSettings;
  onApply: (s: MarkSettings) => void;
  onClose: () => void;
}) {
  const [s, setDraft] = useState(settings);
  useEffect(() => { if (open) setDraft(settings); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const onChange = (patch: Partial<MarkSettings>) => setDraft((d) => ({ ...d, ...patch }));
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal modal-sm" role="dialog" aria-modal="true" aria-label="Candle Marks settings"
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title">Candle Marks</div>
        <div className="set-body">
          <label className="set-row" title="A mark is put on top of every this-many-th candle, counted back from the newest candle (20 = the newest, then every 20th before it)">
            Mark every (candles)
            <NumField value={s.candles} min={MARK_LIMITS[0]} max={MARK_LIMITS[1]} onChange={(candles) => onChange({ candles: Math.floor(candles) })} />
          </label>
        </div>
        <div className="set-foot">
          <button type="button" onClick={() => onChange({ ...MARK_DEFAULTS })}>Reset</button>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" onClick={() => { onApply(s); onClose(); }}>Apply</button>
        </div>
      </div>
    </div>
  );
}

/** Modal: customise the market structure labels (swing size, which of HH / HL / LH / LL to show). */
export function MarketStructureSettings({
  open,
  settings,
  onApply,
  onClose,
}: {
  open: boolean;
  settings: StructSettings;
  onApply: (s: StructSettings) => void;
  onClose: () => void;
}) {
  const [s, setDraft] = useState(settings);
  useEffect(() => { if (open) setDraft(settings); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const onChange = (patch: Partial<StructSettings>) => setDraft((d) => ({ ...d, ...patch }));
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  const checks: { key: 'showHH' | 'showHL' | 'showLH' | 'showLL'; label: string }[] = [
    { key: 'showHH', label: 'Higher high (HH)' },
    { key: 'showHL', label: 'Higher low (HL)' },
    { key: 'showLH', label: 'Lower high (LH)' },
    { key: 'showLL', label: 'Lower low (LL)' },
  ];
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal modal-sm" role="dialog" aria-modal="true" aria-label="Market structure settings"
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title">Market structure (HH · HL · LH · LL)</div>
        <div className="set-body">
          <label className="set-row" title="A high / low is a swing point when it beats this many candles on each side. Bigger = fewer, more important swings">
            Swing size (candles each side)
            <NumField value={s.swing} min={STRUCT_SWING_LIMITS[0]} max={STRUCT_SWING_LIMITS[1]} onChange={(swing) => onChange({ swing: Math.floor(swing) })} />
          </label>
          {checks.map((c) => (
            <label key={c.key} className="set-row set-check">
              <input type="checkbox" checked={s[c.key]} onChange={(e) => onChange({ [c.key]: e.target.checked })} />
              {c.label}
            </label>
          ))}
        </div>
        <div className="set-foot">
          <button type="button" onClick={() => onChange({ ...STRUCT_DEFAULTS })}>Reset</button>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" onClick={() => { onApply(s); onClose(); }}>Apply</button>
        </div>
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

  // Text being typed in the period box (null = show the real period). Lets the box be emptied while typing.
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [editId]);

  if (!ind) return null;

  const typePeriod = (text: string) => {
    setDraft(text);
    const n = Math.floor(Number(text));
    if (text !== '' && n >= 1) onChange({ period: Math.min(1000, n) });
  };
  const commitPeriod = () => {
    const n = Math.floor(Number(draft));
    if (draft !== null) onChange({ period: draft === '' || !(n >= 1) ? 1 : Math.min(1000, n) });
    setDraft(null);
  };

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
            <input type="number" min={1} max={1000} value={draft ?? ind.period}
              onChange={(e) => typePeriod(e.target.value)} onBlur={commitPeriod} />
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
