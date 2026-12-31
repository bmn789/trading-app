import { z } from 'zod';
import type { ChartType } from '../components/ChartTypeSelect';
import type { Indicator } from '../components/IndicatorModals';
import type { Stock } from '../components/StockSearch';
import type { Style } from '../components/StyleControls';
import { POWER_DEFAULTS, type PowerSettings } from './candlePatterns';
import { STRUCT_DEFAULTS, STRUCT_SWING_LIMITS, type StructSettings } from './marketStructure';
import { MARK_DEFAULTS, MARK_LIMITS, type MarkSettings } from './candleMarks';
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

/** Settings of the "MA Auto" signal (auto virtual-trades when two moving averages cross). Whether virtual trading is started is deliberately not saved. */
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
  gapOn: boolean; // candle marks: a mark on every Nth candle
  gapVisible: boolean;
  gapSettings: MarkSettings;
  msOn: boolean; // market structure: HH / HL / LH / LL labels on the swing points
  msVisible: boolean;
  msSettings: StructSettings;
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
  gapOn: false,
  gapVisible: true,
  gapSettings: { ...MARK_DEFAULTS },
  msOn: false,
  msVisible: true,
  msSettings: { ...STRUCT_DEFAULTS },
  maOn: false,
  maAuto: { ...MA_AUTO_DEFAULTS },
  drawings: {},
  lastStyle: { color: PALETTE[0], width: 2 },
});

// ---- validation (zod) ------------------------------------------------------------------------------------
// Chart state comes back from the database and from the browser, so it is never trusted. Every field is checked on
// its own: a field that is missing or malformed is simply left out (and the default is used), never an error.

/** Keeps the valid items of an array and drops the rest. */
const lenientArray = <T extends z.ZodType>(item: T) =>
  z.array(z.unknown()).transform((list) =>
    list.flatMap((x) => {
      const r = item.safeParse(x);
      return r.success ? [r.data as z.output<T>] : [];
    }),
  );

const num = (def: number, lo: number, hi: number, whole = false) =>
  z.number().transform((v) => Math.min(hi, Math.max(lo, whole ? Math.floor(v) : v))).catch(def);

const styleSchema = z.object({ color: z.string(), width: z.number() });
const ptSchema = z.object({ ts: z.number(), price: z.number() });
const indicatorSchema = z.object({
  id: z.number(), kind: z.enum(['sma', 'ema']), period: z.number(), style: styleSchema, visible: z.boolean(),
});
const NEED = { h: 1, line2: 2, line3: 3 } as const;
export const drawingSchema = z
  .object({ id: z.number(), kind: z.enum(['h', 'line2', 'line3']), pts: z.array(ptSchema), style: styleSchema })
  .refine((d) => d.pts.length === NEED[d.kind]);

const bcDefaults = POWER_DEFAULTS;
const HEX = /^#[0-9a-f]{6}$/i;
const bcSettingsSchema = z.object({
  bodyMult: num(bcDefaults.bodyMult, 0.5, 20),
  maxTail: num(bcDefaults.maxTail, 0, 100),
  avgBars: num(bcDefaults.avgBars, 2, 200, true),
  showBuy: z.boolean().catch(bcDefaults.showBuy),
  showSell: z.boolean().catch(bcDefaults.showSell),
  labels: z.boolean().catch(bcDefaults.labels),
  buyColor: z.string().regex(HEX).catch(bcDefaults.buyColor),
  sellColor: z.string().regex(HEX).catch(bcDefaults.sellColor),
});

const gapSettingsSchema = z.object({
  candles: num(MARK_DEFAULTS.candles, MARK_LIMITS[0], MARK_LIMITS[1], true),
});

const msSettingsSchema = z.object({
  swing: num(STRUCT_DEFAULTS.swing, STRUCT_SWING_LIMITS[0], STRUCT_SWING_LIMITS[1], true),
  showHH: z.boolean().catch(STRUCT_DEFAULTS.showHH),
  showHL: z.boolean().catch(STRUCT_DEFAULTS.showHL),
  showLH: z.boolean().catch(STRUCT_DEFAULTS.showLH),
  showLL: z.boolean().catch(STRUCT_DEFAULTS.showLL),
});

const maDefaults = MA_AUTO_DEFAULTS;
const maAutoSchema = z.object({
  fast: num(maDefaults.fast, 1, 1000, true),
  slow: num(maDefaults.slow, 1, 1000, true),
  kind: z.enum(['sma', 'ema']).catch(maDefaults.kind),
  mode: z.enum(['both', 'buy', 'sell']).catch(maDefaults.mode),
  qty: num(maDefaults.qty, 1, 100000, true),
  product: z.enum(['delivery', 'intraday']).catch(maDefaults.product),
  exitOnly: z.boolean().catch(maDefaults.exitOnly),
  reverse: z.boolean().catch(maDefaults.reverse),
});

const drawingsSchema = z.record(z.string(), z.unknown()).transform((rec) => {
  const out: Record<string, Drawing[]> = {};
  const list = lenientArray(drawingSchema);
  for (const [code, v] of Object.entries(rec)) if (Array.isArray(v)) out[code] = list.parse(v) as Drawing[];
  return out;
});

/** One schema per saved field, so a bad field can be dropped without losing the others. */
export const chartFields = {
  stock: z.object({ name: z.string(), code: z.string() }).nullable(),
  interval: z.string().refine((v) => INTERVALS.includes(v)),
  chartType: z.enum(['line', 'candle']),
  indicators: lenientArray(indicatorSchema),
  crossOn: z.boolean(),
  srOn: z.boolean(),
  srVisible: z.boolean(),
  glOn: z.boolean(),
  macdOn: z.boolean(),
  lsrOn: z.boolean(),
  bcOn: z.boolean(),
  bcVisible: z.boolean(),
  bcSettings: bcSettingsSchema,
  obOn: z.boolean(),
  obVisible: z.boolean(),
  gapOn: z.boolean(),
  gapVisible: z.boolean(),
  gapSettings: gapSettingsSchema,
  msOn: z.boolean(),
  msVisible: z.boolean(),
  msSettings: msSettingsSchema,
  maOn: z.boolean(),
  maAuto: maAutoSchema,
  drawings: drawingsSchema,
  lastStyle: styleSchema,
} satisfies { [K in keyof SavedChart]: z.ZodType };

/**
 * Validates untrusted chart state (a full document or a partial patch). Only valid known fields are kept.
 * Fields that are missing or malformed are simply absent from the result.
 */
export function sanitizeChart(raw: unknown): Partial<SavedChart> {
  const out: Record<string, unknown> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out as Partial<SavedChart>;
  const src = raw as Record<string, unknown>;
  for (const [key, schema] of Object.entries(chartFields)) {
    if (!(key in src)) continue;
    const r = schema.safeParse(src[key]);
    if (r.success) out[key] = r.data;
  }
  return out as Partial<SavedChart>;
}
