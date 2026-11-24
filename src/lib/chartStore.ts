import type { ChartType } from '../components/ChartTypeSelect';
import type { Indicator } from '../components/IndicatorModals';
import type { Stock } from '../components/StockSearch';
import { PALETTE, type Style } from '../components/StyleControls';

export const INTERVALS = [
  '1minute', '2minute', '3minute', '4minute', '5minute', '10minute', '15minute', '30minute',
  '60minute', '120minute', '180minute', '240minute', '1day', '1week', '1month',
];

export type Pt = { ts: number; price: number };
export type Tool = 'h' | 'line2' | 'line3';
export type Drawing = { id: number; kind: Tool; pts: Pt[]; style: Style };

export type SavedChart = {
  stock: Stock | null;
  interval: string;
  chartType: ChartType;
  indicators: Indicator[];
  crossOn: boolean;
  drawings: Record<string, Drawing[]>; // per scrip code
  lastStyle: Style;
};

const KEY = 'stocks.chart.v1';

const defaults = (): SavedChart => ({
  stock: null,
  interval: '1day',
  chartType: 'candle',
  indicators: [],
  crossOn: true,
  drawings: {},
  lastStyle: { color: PALETTE[0], width: 2 },
});

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isStyle = (v: unknown): v is Style => isObj(v) && typeof v.color === 'string' && typeof v.width === 'number';
const isPt = (v: unknown): v is Pt => isObj(v) && Number.isFinite(v.ts) && Number.isFinite(v.price);
const isIndicator = (v: unknown): v is Indicator =>
  isObj(v) && Number.isFinite(v.id) && (v.kind === 'sma' || v.kind === 'ema') && Number.isFinite(v.period) &&
  isStyle(v.style) && typeof v.visible === 'boolean';
const NEED = { h: 1, line2: 2, line3: 3 } as const;
const isDrawing = (v: unknown): v is Drawing =>
  isObj(v) && Number.isFinite(v.id) && typeof v.kind === 'string' && v.kind in NEED && isStyle(v.style) &&
  Array.isArray(v.pts) && v.pts.length === NEED[v.kind as Tool] && v.pts.every(isPt);

/** Reads the saved state; anything missing or malformed falls back to its default. */
export function loadChartState(): SavedChart {
  const out = defaults();
  try {
    if (typeof localStorage === 'undefined') return out;
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!isObj(raw)) return out;
    if (isObj(raw.stock) && typeof raw.stock.code === 'string' && typeof raw.stock.name === 'string') {
      out.stock = { name: raw.stock.name, code: raw.stock.code };
    }
    if (typeof raw.interval === 'string' && INTERVALS.includes(raw.interval)) out.interval = raw.interval;
    if (raw.chartType === 'line' || raw.chartType === 'candle') out.chartType = raw.chartType;
    if (Array.isArray(raw.indicators)) out.indicators = raw.indicators.filter(isIndicator);
    if (typeof raw.crossOn === 'boolean') out.crossOn = raw.crossOn;
    if (isObj(raw.drawings)) {
      for (const [code, list] of Object.entries(raw.drawings)) {
        if (Array.isArray(list)) out.drawings[code] = list.filter(isDrawing);
      }
    }
    if (isStyle(raw.lastStyle)) out.lastStyle = raw.lastStyle;
  } catch { /* corrupt JSON or storage unavailable: use defaults */ }
  return out;
}

/** Merges `patch` into the saved state. */
export function saveChartState(patch: Partial<SavedChart>) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(KEY, JSON.stringify({ ...loadChartState(), ...patch }));
  } catch { /* storage full/unavailable: state just isn't remembered */ }
}
