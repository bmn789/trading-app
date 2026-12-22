import type { ChartType } from '../components/ChartTypeSelect';
import type { Indicator } from '../components/IndicatorModals';
import type { Stock } from '../components/StockSearch';
import type { Style } from '../components/StyleControls';
import { POWER_DEFAULTS, type PowerSettings } from './candlePatterns';
import { PALETTE } from './palette';

/** Saved chart setup: shared by the browser (chartStore.ts) and the server (api/charts/state.ts), which sanitizes input. */
export const INTERVALS = [
  '1minute', '2minute', '3minute', '4minute', '5minute', '10minute', '15minute', '30minute',
  '60minute', '120minute', '180minute', '240minute', '1day', '1week', '1month',
];

/** Short label for an interval value: 1minute → 1m, 60minute → 1h, 120minute → 2h, 1day → 1D, 1week → 1W, 1month → 1M. */
export function intervalLabel(iv: string): string {
  const m = /^(\d+)minute$/.exec(iv);
  if (m) {
    const n = parseInt(m[1], 10);
    return n >= 60 && n % 60 === 0 ? `${n / 60}h` : `${n}m`;
  }
  const d = /^(\d+)(day|week|month)$/.exec(iv);
  return d ? `${d[1]}${{ day: 'D', week: 'W', month: 'M' }[d[2] as 'day' | 'week' | 'month']}` : iv;
}

export type Pt ={ ts: number; price: number };
export type Tool = 'h' | 'line2' | 'line3';
export type Drawing = { id: number; kind: Tool; pts: Pt[]; style: Style };

/** Settings of the "MA Auto" signal (auto paper-trades when two moving averages cross). Whether paper trading is started is deliberately not saved. */
export type MaAutoSettings = {
  fast: number; // period of the faster MA
  slow: number; // period of the slower MA
  kind: 'sma' | 'ema';
  mode: 'both' | 'buy' | 'sell';
  qty: number; // shares per trade
  product: 'delivery' | 'intraday'; // delivery: buy, then sell what you hold · intraday: sell (short) first, buy back to close
  exitOnly: boolean; // true: you open the position yourself, MA Auto only exits the one you pick (whole quantity)
  reverse: boolean; // true: trade against the crossover (sell on a buy signal, buy on a sell signal)
};

export const MA_AUTO_DEFAULTS: MaAutoSettings = { fast: 9, slow: 21, kind: 'ema', mode: 'both', qty: 1, product: 'delivery', exitOnly: false, reverse: false };

export type SavedChart = {
  stock: Stock | null;
  interval: string;
  chartType: ChartType;
  indicators: Indicator[]; // moving-average lines (all live under one "Moving averages" parent)
  crossOn: boolean;
  srOn: boolean; // auto support / resistance indicator added to the chart
  srVisible: boolean;
  glOn: boolean; // Gain / Loss pane under the price chart
  macdOn: boolean; // MACD pane under the price chart
  lsrOn: boolean; // latest support / resistance lines (max two, from the newest price)
  bcOn: boolean; // big-candle (small tails) indicator added to the chart
  bcVisible: boolean;
  bcSettings: PowerSettings;
  obOn: boolean; // open-candle breakout signal
  obVisible: boolean;
  maOn: boolean; // MA Auto lines + crossovers shown on the chart (trading itself always starts off)
  maAuto: MaAutoSettings;
  drawings: Record<string, Drawing[]>; // per scrip code
  lastStyle: Style;
};

export const defaultChart = (): SavedChart => ({
  stock: null,
  interval: '1day',
  chartType: 'candle',
  indicators: [],
  crossOn: true,
  srOn: false,
  srVisible: true,
  glOn: false,
  macdOn: false,
  lsrOn: false,
  bcOn: false,
  bcVisible: true,
  bcSettings: { ...POWER_DEFAULTS },
  obOn: false,
  obVisible: true,
  maOn: false,
  maAuto: { ...MA_AUTO_DEFAULTS },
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

/**
 * Validates untrusted chart state (a full document or a partial patch). Only valid known fields are kept.
 * Fields that are missing or malformed are simply absent from the result.
 */
export function sanitizeChart(raw: unknown): Partial<SavedChart> {
  const out: Partial<SavedChart> = {};
  if (!isObj(raw)) return out;
  if (raw.stock === null) out.stock = null;
  else if (isObj(raw.stock) && typeof raw.stock.code === 'string' && typeof raw.stock.name === 'string') {
    out.stock = { name: raw.stock.name, code: raw.stock.code };
  }
  if (typeof raw.interval === 'string' && INTERVALS.includes(raw.interval)) out.interval = raw.interval;
  if (raw.chartType === 'line' || raw.chartType === 'candle') out.chartType = raw.chartType;
  if (Array.isArray(raw.indicators)) out.indicators = raw.indicators.filter(isIndicator);
  for (const k of ['crossOn', 'srOn', 'srVisible', 'glOn', 'macdOn', 'lsrOn', 'bcOn', 'bcVisible', 'obOn', 'obVisible', 'maOn'] as const) {
    if (typeof raw[k] === 'boolean') out[k] = raw[k];
  }
  if (isObj(raw.bcSettings)) {
    const s = raw.bcSettings;
    const d = POWER_DEFAULTS;
    const num = (v: unknown, def: number, lo: number, hi: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def;
    const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
    const col = (v: unknown, def: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : def);
    out.bcSettings = {
      bodyMult: num(s.bodyMult, d.bodyMult, 0.5, 20),
      maxTail: num(s.maxTail, d.maxTail, 0, 100),
      avgBars: Math.floor(num(s.avgBars, d.avgBars, 2, 200)),
      showBuy: bool(s.showBuy, d.showBuy),
      showSell: bool(s.showSell, d.showSell),
      labels: bool(s.labels, d.labels),
      buyColor: col(s.buyColor, d.buyColor),
      sellColor: col(s.sellColor, d.sellColor),
    };
  }
  if (isObj(raw.maAuto)) {
    const s = raw.maAuto;
    const d = MA_AUTO_DEFAULTS;
    const int = (v: unknown, def: number, lo: number, hi: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : def;
    out.maAuto = {
      fast: int(s.fast, d.fast, 1, 1000),
      slow: int(s.slow, d.slow, 1, 1000),
      kind: s.kind === 'sma' || s.kind === 'ema' ? s.kind : d.kind,
      mode: s.mode === 'both' || s.mode === 'buy' || s.mode === 'sell' ? s.mode : d.mode,
      qty: int(s.qty, d.qty, 1, 100000),
      product: s.product === 'delivery' || s.product === 'intraday' ? s.product : d.product,
      exitOnly: typeof s.exitOnly === 'boolean' ? s.exitOnly : d.exitOnly,
      reverse: typeof s.reverse === 'boolean' ? s.reverse : d.reverse,
    };
  }
  if (isObj(raw.drawings)) {
    const drawings: Record<string, Drawing[]> = {};
    for (const [code, list] of Object.entries(raw.drawings)) {
      if (Array.isArray(list)) drawings[code] = list.filter(isDrawing);
    }
    out.drawings = drawings;
  }
  if (isStyle(raw.lastStyle)) out.lastStyle = { color: raw.lastStyle.color, width: raw.lastStyle.width };
  return out;
}
