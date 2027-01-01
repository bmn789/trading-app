import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  TickMarkType,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LineWidth,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { fmtCandleTime, fmtClock, ist } from '../lib/time';
import { readColors, watchColorScheme, withAlpha, type ChartColors } from '../lib/chartTheme';
import StyleControls, { PALETTE, type Style } from './StyleControls';
import Movable from './Movable';
import DrawingToolbar from './DrawingToolbar';
import { DrawingPrimitive } from '../lib/drawingPrimitive';
import ChartTypeSelect from './ChartTypeSelect';
import { ICONS, MenuItem, Switch } from './MenuItem';
import { CandleMarkSettings, MarketStructureSettings, IndicatorSearch, IndicatorSettings, PowerCandleSettings, type CatalogItem, type Indicator } from './IndicatorModals';
import { findCandleMarks } from '../lib/candleMarks';
import { loadChartState, saveChartState, type Drawing, type Pt, type Tool } from '../lib/chartStore';
import { findLatestLevels, findLevels } from '../lib/supportResistance';
import { findOpenBreakouts, findPowerCandles } from '../lib/candlePatterns';
import { findStructure } from '../lib/marketStructure';
import { calcMacd } from '../lib/macd';
import { calcMA, latestMaCross, maCrossings } from '../lib/movingAverage';
import MaAutoPanel, { type ExitItem, type MaStatus } from './MaAutoPanel';
import { closeShort, DUP_SIGNAL, exitOrder, fetchAccount, inr, intradayPnl, isFno, marketOpen, openLong, openShort, placeOrder, usePaper, type Result } from '../lib/paperStore';
import type { MaAutoSettings } from '../lib/chartValidate';

export type Candle = { ts: number; o: number; h: number; l: number; c: number; v: number };

type Props = {
  candles: Candle[]; // ascending by ts
  intraday: boolean;
  loading: boolean;
  canLoadOlder: boolean;
  onNeedOlder: () => void;
  title?: string;
  stock?: { code: string; name: string } | null; // the stock the candles belong to (MA Auto trades it)
  interval?: string; // the interval the candles were fetched with
  latestLevels?: boolean; // latest support / resistance lines (right menu > Charts)
  macd?: boolean; // extra pane: MACD (12, 26, 9) on the same time axis
  gainLoss?: boolean; // extra pane: % change vs the first candle's open, on the same time axis
  onSignalsActive?: (on: boolean) => void; // tells the right menu whether any signal is switched on
  signalsSlot?: HTMLElement | null; // right-menu "Signals" panel the Power Candles controls are rendered into
  onAutoActive?: (on: boolean) => void; // tells the right menu whether auto trade (MA Auto) is switched on
  autoSlot?: HTMLElement | null; // right-menu "Auto trade" panel the MA Auto controls are rendered into
  toolbarSlot?: HTMLElement | null; // header element the chart-type / indicator controls are rendered into
  drawKey?: string; // drawings are kept per key (e.g. the scrip code)
};

const RIGHT_PAD = 8; // empty slots allowed after the last candle
const START_STEP = 9; // pixels per candle when a chart is first shown
const MIN_STEP = 0.15; // fewest pixels per candle when zoomed out
const MAX_STEP = 48;
const LOAD_TRIGGER = 15; // fetch older data when this many slots (or fewer) remain on the left
const PRICE_STRETCH = 3; // the price pane is this many times taller than each extra pane (MACD, Gain / Loss)
const SIGNAL_COLOR = '#f59e0b'; // MACD signal line

const fmtNum = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtVol = (n: number) =>
  n >= 1e7 ? `${(n / 1e7).toFixed(2)}Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(2)}L` : n.toLocaleString('en-IN');
const sgn = (v: number) => (v > 0 ? '+' : '');
const fmtM = (v: number) => `${sgn(v)}${Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)}`;
const lineWidth = (w: number): LineWidth => Math.min(4, Math.max(1, Math.round(w))) as LineWidth;
const toTime = (ts: number) => ts as UTCTimestamp;
const NEED: Record<Tool, number> = { h: 1, line2: 2, line3: 3 }; // points each drawing tool needs

// Drawings are stored as (timestamp, price). These map between timestamps and fractional candle slots (indexes),
// extrapolating past both ends of the data so points can be placed in the empty space too.
const stepOf = (c: Candle[]) => (c.length > 1 ? Math.max(1, c[c.length - 1].ts - c[c.length - 2].ts) : 60);
function slotOfTs(c: Candle[], ts: number): number {
  const n = c.length;
  if (!n) return 0;
  if (ts <= c[0].ts) return (ts - c[0].ts) / stepOf(c);
  if (ts >= c[n - 1].ts) return n - 1 + (ts - c[n - 1].ts) / stepOf(c);
  let a = 0, b = n - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (c[m].ts <= ts) a = m; else b = m; }
  return a + (ts - c[a].ts) / (c[b].ts - c[a].ts);
}
function tsOfSlot(c: Candle[], sl: number): number {
  const n = c.length;
  if (!n) return 0;
  if (sl <= 0) return c[0].ts + sl * stepOf(c);
  if (sl >= n - 1) return c[n - 1].ts + (sl - (n - 1)) * stepOf(c);
  const a = Math.floor(sl);
  return c[a].ts + (sl - a) * (c[a + 1].ts - c[a].ts);
}
const volPoint = (c: Candle, th: ChartColors) => ({ time: toTime(c.ts), value: c.v, color: withAlpha(c.c >= c.o ? th.up : th.down, 0.5) });

/** Everything created on the chart, so effects can add / remove their own series. */
type Lw = {
  chart: IChartApi;
  candle: ISeriesApi<'Candlestick'>;
  area: ISeriesApi<'Area'>;
  vol: ISeriesApi<'Histogram'>;
  markers: ISeriesMarkersPluginApi<Time>[];
};

export default function StockChart({ candles, intraday, loading, canLoadOlder, onNeedOlder, title, stock, interval, drawKey, toolbarSlot, signalsSlot, onSignalsActive, autoSlot, onAutoActive, gainLoss, macd: macdOn, latestLevels }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const lw = useRef<Lw | null>(null);
  const [theme, setTheme] = useState<ChartColors | null>(null); // null until the chart exists
  const [saved] = useState(loadChartState); // restored once, on mount
  const [type, setType] = useState(saved.chartType);
  const [hoverTs, setHoverTs] = useState<number | null>(null); // candle under the crosshair
  const [tip, setTip] = useState<string | null>(null); // description of the signal marker under the pointer
  const [atLive, setAtLive] = useState(true);
  const [selInd, setSelInd] = useState<string | null>(null); // 'ma:<id>' // indicator highlighted in the legend
  const [indicators, setIndicators] = useState<Indicator[]>(saved.indicators);
  const [crossOn, setCrossOn] = useState(saved.crossOn);
  const [srOn, setSrOn] = useState(saved.srOn);
  const [srVisible, setSrVisible] = useState(saved.srVisible);
  const [bcOn, setBcOn] = useState(saved.bcOn);
  const [bcVisible, setBcVisible] = useState(saved.bcVisible);
  const [bcSet, setBcSet] = useState(saved.bcSettings);
  const [bcEdit, setBcEdit] = useState(false); // Power Candles settings modal
  const [obOn, setObOn] = useState(saved.obOn);
  const [gapOn, setGapOn] = useState(saved.gapOn);
  const [gapVisible, setGapVisible] = useState(saved.gapVisible);
  const [gapSet, setGapSet] = useState(saved.gapSettings);
  const [gapEdit, setGapEdit] = useState(false); // Candle Marks settings modal
  const [msOn, setMsOn] = useState(saved.msOn);
  const [msVisible, setMsVisible] = useState(saved.msVisible);
  const [msSet, setMsSet] = useState(saved.msSettings);
  const [msEdit, setMsEdit] = useState(false); // market structure settings modal
  const [maSet, setMaSet] = useState<MaAutoSettings>(saved.maAuto);
  const [maOn, setMaOn] = useState(saved.maOn); // draw the two MAs + their crossovers
  const [maTrade, setMaTrade] = useState(false); // place virtual orders on crossovers; never restored, always starts off
  const [maStatus, setMaStatus] = useState<MaStatus>(null);
  useEffect(() => onSignalsActive?.(bcOn || obOn || gapOn || msOn), [bcOn, obOn, gapOn, msOn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onAutoActive?.(maOn), [maOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const [obVisible, setObVisible] = useState(saved.obVisible);
  const structure = useMemo(
    () => (msOn && msVisible ? findStructure(candles, msSet) : []),
    [msOn, msVisible, candles, msSet],
  );
  const candleMarks = useMemo(
    () => (gapOn && gapVisible ? findCandleMarks(candles.length, gapSet.candles) : []),
    [gapOn, gapVisible, candles.length, gapSet.candles],
  );
  const openBreaks = useMemo(
    () => (obOn && obVisible && intraday ? findOpenBreakouts(candles) : []),
    [obOn, obVisible, intraday, candles],
  );
  const macdData = useMemo(() => (macdOn ? calcMacd(candles.map((c) => c.c)) : null), [macdOn, candles]);
  const bigCandles = useMemo(
    () => (bcOn && bcVisible ? findPowerCandles(candles, bcSet) : []),
    [bcOn, bcVisible, candles, bcSet],
  );
  const levels = useMemo(() => (srOn && srVisible ? findLevels(candles) : []), [srOn, srVisible, candles]);
  const latest = useMemo(() => (latestLevels ? findLatestLevels(candles) : []), [latestLevels, candles]);
  const [indSearch, setIndSearch] = useState(false); // "add indicator" search modal
  const [editId, setEditId] = useState<number | null>(null); // indicator being customised
  const indId = useRef(1 + Math.max(0, ...saved.indicators.map((i) => i.id)));
  // Drawing tools. Drawings are kept per stock (`drawKey`), saved with the rest of the chart setup.
  const key = drawKey ?? '';
  const [tool, setTool] = useState<Tool | null>(null);
  const [pending, setPending] = useState<Pt[]>([]); // points placed so far for the shape being drawn
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [store, setStore] = useState<Record<string, Drawing[]>>(saved.drawings);
  const [sel, setSel] = useState<number | null>(null);
  const [lastStyle, setLastStyle] = useState<Style>(saved.lastStyle); // colour + thickness for new drawings
  const [hideDraw, setHideDraw] = useState(false);
  const drawings = store[key] ?? [];
  const selected = drawings.find((d) => d.id === sel) ?? null;
  const nextId = useRef(1 + Math.max(0, ...Object.values(saved.drawings).flat().map((d) => d.id)));
  // Remember the chart setup. Drawings change on every pointer-move while being dragged, so write after a short pause.
  useEffect(() => {
    const t = setTimeout(
      () => saveChartState({ chartType: type, indicators, crossOn, srOn, srVisible, bcOn, bcVisible, bcSettings: bcSet, obOn, obVisible, gapOn, gapVisible, gapSettings: gapSet, msOn, msVisible, msSettings: msSet, maOn, maAuto: maSet, drawings: store, lastStyle }),
      300,
    );
    return () => clearTimeout(t);
  }, [type, indicators, crossOn, srOn, srVisible, bcOn, bcVisible, bcSet, obOn, obVisible, gapOn, gapVisible, gapSet, msOn, msVisible, msSet, maOn, maSet, store, lastStyle]);

  // ── MA Auto: virtual-trade when the fast MA crosses the slow one (on the last closed candle) ──
  // Every position is an order with an order id (oid). Buying more adds to the same order; Exit only closes the
  // order you picked, by its oid, and the server decides from the database copy of the account (not this tab's cache).
  const paper = usePaper();
  const maRun = useRef<{ key: string; lastTs: number } | null>(null);
  const maBusy = useRef(false);
  const maTrading = maOn && maTrade;
  const [maExitOid, setMaExitOid] = useState<string | null>(null);
  const exitItems = useMemo<ExitItem[]>(() => {
    if (!stock) return [];
    const out: ExitItem[] = [];
    for (const h of paper.positions) {
      if (h.code === stock.code) out.push({ oid: h.oid, kind: 'delivery', ...(h.short ? { long: false } : {}), label: `#${h.oid} · Delivery${h.short ? ' short' : ''} · ${h.qty} @ ${inr(h.avg)}`, qty: h.qty, entry: h.avg });
    }
    for (const s of paper.shorts) {
      if (s.code === stock.code) out.push({ oid: s.oid, kind: 'intraday', long: s.long, label: `#${s.oid} · Intraday ${s.long ? 'buy' : 'sell'} · ${s.qty} @ ${inr(s.entry)}`, qty: s.qty, entry: s.entry });
    }
    return out;
  }, [paper.positions, paper.shorts, stock]);
  useEffect(() => setMaExitOid(null), [stock?.code]); // a pick belongs to one stock
  useEffect(() => {
    // Pre-select when there is only one order and nothing is picked yet (never switches a pick by itself).
    if (maSet.exitOnly && !maExitOid && !maTrade && exitItems.length === 1) setMaExitOid(exitItems[0].oid);
  }, [maSet.exitOnly, maExitOid, maTrade, exitItems]);
  useEffect(() => {
    if (!maTrading) { maRun.current = null; setMaStatus(null); return; }
    if (!stock || candles.length < 3 || maSet.fast >= maSet.slow) return;
    const key = `${stock.code}|${interval ?? ''}|${maSet.kind}|${maSet.fast}|${maSet.slow}`;
    const closedTs = candles[candles.length - 2].ts;
    // First look after starting (or after the stock / interval / MAs changed): remember where we are, don't trade old crosses.
    if (!maRun.current || maRun.current.key !== key) {
      maRun.current = { key, lastTs: closedTs };
      setMaStatus({ kind: 'info', text: 'Waiting for the next crossover…' });
      return;
    }
    const cross = latestMaCross(candles, maSet.kind, maSet.fast, maSet.slow);
    if (!cross || cross.ts <= maRun.current.lastTs) return;
    maRun.current.lastTs = cross.ts; // each cross fires once here, and the server refuses a repeat of the same signal id
    // Reverse: trade against the crossover, so an up-cross (buy signal) sells and a down-cross (sell signal) buys.
    const buy = (cross.dir > 0) !== maSet.reverse;
    if (maSet.exitOnly) {
      if (!maExitOid) { setMaStatus({ kind: 'err', text: 'Crossover seen, but no order is picked to exit' }); return; }
    } else if (buy ? maSet.mode === 'sell' : maSet.mode === 'buy') {
      setMaStatus({ kind: 'info', text: `${buy ? 'Buy' : 'Sell'} signal ignored (${maSet.mode === 'buy' ? 'buy' : 'sell'} only)` });
      return;
    }
    const label = `${buy ? 'BUY' : 'SELL'} ${stock.name}`;
    if (!marketOpen(Date.now(), stock.code)) { setMaStatus({ kind: 'err', text: `${label}: market closed (${isFno(stock.code) ? '3:40' : '3:30'} PM IST close), signal skipped` }); return; }
    if (maBusy.current) return;
    maBusy.current = true;

    const st = stock;
    const set = maSet;
    const exitOid = maExitOid;
    const price = candles[candles.length - 1].c;
    // One id per crossover per target: the server keeps it, so two tabs / a retry can't fill the same signal twice.
    const signal = `ma:${st.code}:${interval ?? ''}:${set.kind}${set.fast}-${set.slow}:${cross.ts}:${set.exitOnly ? exitOid : set.product}`;
    const time = fmtClock();

    void (async () => {
      try {
        const acc = await fetchAccount(); // latest holdings from the database, not this tab's cached copy
        const pos = acc.positions.find((p) => p.code === st.code && !p.short); // a delivery short is not "held shares to sell"
        const sh = acc.shorts.find((s) => s.code === st.code);
        const qty = set.qty;
        // Profit / loss an order books when it closes a position (same formulas as paperCore: price − avg, entry − price).
        let pnl: number | undefined;
        let run: (() => Promise<Result>) | null = null;
        let did = '';
        let skip = '';
        if (set.exitOnly) {
          // Close the whole picked order with the opposite signal: a delivery order or an intraday buy is sold on a
          // sell signal, an intraday sell is bought back on a buy signal.
          const h = acc.positions.find((p) => p.oid === exitOid);
          const s = acc.shorts.find((x) => x.oid === exitOid);
          if (!h && !s) skip = `order #${exitOid} is already closed`;
          else if (((h && !h.short) || s?.long) && buy) { setMaStatus({ kind: 'info', text: `Buy signal ignored (waiting for a sell signal to exit #${exitOid})` }); return; }
          else if ((h?.short || (s && !s.long)) && !buy) { setMaStatus({ kind: 'info', text: `Sell signal ignored (waiting for a buy signal to exit #${exitOid})` }); return; }
          else if (h?.short) { did = `EXIT BUY (close delivery short) ${h.qty}`; pnl = (h.avg - price) * h.qty; run = () => exitOrder(h.oid, price, signal, true); }
          else if (h) { did = `EXIT SELL ${h.qty}`; pnl = (price - h.avg) * h.qty; run = () => exitOrder(h.oid, price, signal, true); }
          else if (s) { did = s.long ? `EXIT SELL (close intraday buy) ${s.qty}` : `EXIT BUY (close short) ${s.qty}`; pnl = intradayPnl(s, price); run = () => exitOrder(s.oid, price, signal, true); }
        } else if (set.product === 'delivery') {
          if (buy) { did = `BUY ${qty}`; run = () => placeOrder('BUY', st, qty, price, signal); }
          else if (pos) { const q = Math.min(qty, pos.qty); did = `SELL ${q}`; pnl = (price - pos.avg) * q; run = () => placeOrder('SELL', st, q, price, signal); }
          else skip = 'nothing held to sell, so nothing to do (Delivery sells only shares you hold)';
        } else if (sh) {
          // Intraday needs no holding. A signal against the open intraday position closes it (net to flat);
          // a signal in its own direction adds to it.
          if (!!sh.long === buy) {
            did = buy ? `BUY (intraday) ${qty}` : `SELL (intraday) ${qty}`;
            run = () => (buy ? openLong(st, qty, price, signal) : openShort(st, qty, price, signal));
          } else {
            const q = Math.min(qty, sh.qty);
            did = sh.long ? `SELL (close intraday buy) ${q}` : `BUY (close intraday sell) ${q}`;
            pnl = intradayPnl(sh, price, q);
            run = () => closeShort(st.code, q, price, true, signal, sh.oid);
          }
        } else if (buy) { did = `BUY (intraday) ${qty}`; run = () => openLong(st, qty, price, signal); }
        else { did = `SELL (intraday) ${qty}`; run = () => openShort(st, qty, price, signal); }
        // A skipped signal is not a failure (nothing was attempted), so show it as info, not as an error.
        if (!run) { setMaStatus({ kind: 'info', text: `${label}: ${skip}` }); return; }
        const r = await run();
        if (r.ok) {
          setMaStatus({
            kind: 'ok',
            text: `${did} × ${st.name} @ ${inr(price)}${r.oid ? ` · #${r.oid}` : ''} · ${time}` +
              (pnl != null ? ` · P&L ${pnl > 0 ? '+' : ''}${inr(pnl)}` : ''),
            pnl,
          });
        } else if (r.error === DUP_SIGNAL) {
          setMaStatus({ kind: 'info', text: `${label}: already placed for this crossover (another tab / device did it)` });
        } else {
          setMaStatus({ kind: 'err', text: `${label}: ${r.error}` });
        }
      } finally {
        maBusy.current = false;
      }
    })();
  }, [candles, maTrading, maSet, stock, interval, maExitOid]);

  // MA Auto lines (fast / slow) and where they cross, over the whole history.
  const MA_FAST = 'var(--up)', MA_SLOW = 'var(--down)'; // green fast line, red slow line (theme up / down colours)
  const maLines = useMemo(() => {
    if (!maOn || maSet.fast >= maSet.slow) return null;
    const fast = calcMA(maSet.kind, maSet.fast, candles);
    const slow = calcMA(maSet.kind, maSet.slow, candles);
    const marks = maCrossings(fast, slow).map((c) => ({ i: c.i, v: fast[c.i], dir: c.dir }));
    return { fast, slow, marks };
  }, [maOn, maSet.kind, maSet.fast, maSet.slow, candles]);

  // ── the chart (lightweight-charts) ──
  // Everything below keeps the canvas in sync with React state: one effect per kind of series.
  const n = candles.length;
  const datasetKey = `${stock?.code ?? ''}|${interval ?? ''}`;
  // Latest values for the chart's own event handlers, which are created once.
  const live = useRef({ n, onNeedOlder, canLoadOlder, loading, intraday, candles });
  live.current = { n, onNeedOlder, canLoadOlder, loading, intraday, candles };
  const colors = useRef<ChartColors | null>(null);
  if (!colors.current) colors.current = readColors();
  const interacted = useRef(false); // the user (not a data load) moved the chart: only then fetch older candles
  const prev = useRef<{ key: string; first: number | null; last: number; n: number }>({ key: '', first: null, last: 0, n: 0 });
  const tipById = useRef(new Map<string, string>());
  const indSeries = useRef(new Map<number, ISeriesApi<'Line'>>());
  const maSeries = useRef<ISeriesApi<'Line'>[]>([]);
  const paneSeries = useRef<{
    gl: ISeriesApi<'Baseline'> | null;
    hist: ISeriesApi<'Histogram'> | null;
    macd: ISeriesApi<'Line'> | null;
    sig: ISeriesApi<'Line'> | null;
  }>({ gl: null, hist: null, macd: null, sig: null });
  const priceLines = useRef<{ ser: ISeriesApi<SeriesType>; line: IPriceLine }[]>([]);

  // Create the chart once.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const c = (colors.current = readColors());
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: c.surface },
        textColor: c.muted,
        fontSize: 11,
        panes: { separatorColor: c.grid },
      },
      grid: { vertLines: { color: c.grid }, horzLines: { color: c.grid } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderVisible: false },
      timeScale: {
        borderVisible: false,
        rightOffset: RIGHT_PAD,
        barSpacing: START_STEP,
        minBarSpacing: MIN_STEP,
        maxBarSpacing: MAX_STEP,
        timeVisible: live.current.intraday,
        secondsVisible: false,
        tickMarkFormatter: (t: Time, kind: TickMarkType) => {
          const d = ist((t as number) * 1000);
          return kind === TickMarkType.Year ? d.format('YYYY') : kind === TickMarkType.Month ? d.format('MMM') : kind === TickMarkType.DayOfMonth ? d.format('D MMM') : d.format('HH:mm');
        },
      },
      localization: {
        priceFormatter: fmtNum,
        timeFormatter: (t: Time) => fmtCandleTime(t as number, live.current.intraday, true),
      },
    });
    const candle = chart.addSeries(CandlestickSeries, { borderVisible: false });
    const area = chart.addSeries(AreaSeries, { visible: false, lineWidth: 2 });
    const vol = chart.addSeries(HistogramSeries, {
      priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false,
    });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } });
    chart.priceScale('right', 0).applyOptions({ scaleMargins: { top: 0.08, bottom: 0.18 } });
    lw.current = { chart, candle, area, vol, markers: [createSeriesMarkers(candle, []), createSeriesMarkers(area, [])] };

    chart.subscribeCrosshairMove((p) => {
      setHoverTs(p.time != null ? (p.time as number) : null);
      setTip(p.hoveredObjectId != null ? (tipById.current.get(String(p.hoveredObjectId)) ?? null) : null);
    });
    chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      setAtLive(Math.abs(chart.timeScale().scrollPosition() - RIGHT_PAD) < 0.5);
      if (!r || !interacted.current) return;
      interacted.current = false;
      const l = live.current;
      if (l.n && l.canLoadOlder && !l.loading && r.from < LOAD_TRIGGER) l.onNeedOlder();
    });
    const mark = () => { interacted.current = true; };
    const onMove = (e: PointerEvent) => { if (e.buttons) mark(); };
    el.addEventListener('wheel', mark, { passive: true, capture: true });
    el.addEventListener('pointermove', onMove, { capture: true });
    el.addEventListener('touchmove', mark, { passive: true, capture: true });
    const stopWatching = watchColorScheme(() => { colors.current = readColors(); setTheme(colors.current); });
    setTheme(c);

    return () => {
      stopWatching();
      el.removeEventListener('wheel', mark, { capture: true });
      el.removeEventListener('pointermove', onMove, { capture: true });
      el.removeEventListener('touchmove', mark, { capture: true });
      chart.remove();
      lw.current = null;
      indSeries.current.clear();
      maSeries.current = [];
      paneSeries.current = { gl: null, hist: null, macd: null, sig: null };
      priceLines.current = [];
      prev.current = { key: '', first: null, last: 0, n: 0 };
    };
  }, []);

  // Theme (light / dark) and candle colours.
  useEffect(() => {
    const s = lw.current;
    if (!s || !theme) return;
    s.chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: theme.surface }, textColor: theme.muted, panes: { separatorColor: theme.grid } },
      grid: { vertLines: { color: theme.grid }, horzLines: { color: theme.grid } },
      crosshair: {
        vertLine: { color: theme.muted, labelBackgroundColor: theme.ink, style: LineStyle.Dashed },
        horzLine: { color: theme.muted, labelBackgroundColor: theme.ink, style: LineStyle.Dashed },
      },
    });
    s.candle.applyOptions({ upColor: theme.up, downColor: theme.down, wickUpColor: theme.up, wickDownColor: theme.down });
    s.vol.setData(candles.map((c) => volPoint(c, theme)));
  }, [theme]); // eslint-disable-line react-hooks/exhaustive-deps

  // Candles ↔ line, and the line's colour (green when the last candle is up, red when down).
  const last = candles[n - 1];
  const lineTone = last && last.c >= (candles[n - 2]?.c ?? last.o) ? 'up' : 'down';
  useEffect(() => {
    const s = lw.current;
    if (!s || !theme) return;
    const col = theme[lineTone];
    s.candle.applyOptions({ visible: type === 'candle' });
    s.area.applyOptions({ visible: type === 'line', lineColor: col, topColor: withAlpha(col, 0.28), bottomColor: withAlpha(col, 0) });
  }, [type, lineTone, theme]);

  useEffect(() => { lw.current?.chart.applyOptions({ timeScale: { timeVisible: intraday } }); }, [intraday]);

  // Candles and volume. A live tick only touches the last candle; older candles being prepended must not move the view.
  useLayoutEffect(() => {
    const s = lw.current;
    if (!s) return;
    const p = prev.current;
    if (p.key !== datasetKey) { p.key = datasetKey; p.first = null; }
    if (!n) {
      s.candle.setData([]); s.area.setData([]); s.vol.setData([]);
      p.first = null; p.n = 0;
      setHoverTs(null);
      return;
    }
    const th = colors.current!;
    const first = candles[0].ts;
    const tail = candles[n - 1];
    const put = (c: Candle) => {
      s.candle.update({ time: toTime(c.ts), open: c.o, high: c.h, low: c.l, close: c.c });
      s.area.update({ time: toTime(c.ts), value: c.c });
      s.vol.update(volPoint(c, th));
    };
    if (p.first === first && (n === p.n || n === p.n + 1) && tail.ts >= p.last) {
      put(tail);
    } else {
      const ts = s.chart.timeScale();
      const before = p.first !== null && first < p.first ? ts.getVisibleLogicalRange() : null;
      s.candle.setData(candles.map((c) => ({ time: toTime(c.ts), open: c.o, high: c.h, low: c.l, close: c.c })));
      s.area.setData(candles.map((c) => ({ time: toTime(c.ts), value: c.c })));
      s.vol.setData(candles.map((c) => volPoint(c, th)));
      if (p.first === null) {
        ts.resetTimeScale(); // fresh load → jump to the latest candle
      } else if (before) {
        const k = candles.findIndex((c) => c.ts >= (p.first as number));
        const shift = k < 0 ? n : k;
        ts.setVisibleLogicalRange({ from: before.from + shift, to: before.to + shift });
      }
    }
    p.first = first; p.last = tail.ts; p.n = n;
  }, [candles, datasetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recompute an indicator only when its type/period or the candles change (not when only its colour changes).
  const sig = indicators.map((i) => `${i.id}:${i.kind}:${i.period}`).join('|');
  const series = useMemo(() => {
    const out: Record<number, number[]> = {};
    for (const ind of indicators) out[ind.id] = calcMA(ind.kind, ind.period, candles);
    return out;
  }, [candles, sig]); // eslint-disable-line react-hooks/exhaustive-deps

  // Crossovers between the fastest and the slowest visible moving average.
  const crosses = useMemo(() => {
    const act = indicators.filter((i) => i.visible).sort((a, b) => a.period - b.period);
    if (!crossOn || act.length < 2) return [] as { i: number; v: number; dir: 1 | -1; fast: Indicator; slow: Indicator }[];
    const fast = act[0], slow = act[act.length - 1];
    if (fast.period === slow.period) return [];
    const f = series[fast.id], sl = series[slow.id];
    const out: { i: number; v: number; dir: 1 | -1; fast: Indicator; slow: Indicator }[] = [];
    for (let i = 1; i < candles.length; i++) {
      if (![f[i], sl[i], f[i - 1], sl[i - 1]].every(Number.isFinite)) continue;
      const a = f[i - 1] - sl[i - 1], b = f[i] - sl[i];
      if (a <= 0 && b > 0) out.push({ i, v: f[i], dir: 1, fast, slow });
      else if (a >= 0 && b < 0) out.push({ i, v: f[i], dir: -1, fast, slow });
    }
    return out;
  }, [series, indicators, crossOn, candles]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickInd = (item: CatalogItem) => {
    if (item.kind === 'sr') { setSrOn(true); setSrVisible(true); setIndSearch(false); return; }
    const style = { color: PALETTE[(indicators.length + 1) % PALETTE.length], width: 2 };
    // Moving averages all live under the one "Moving averages" parent, so this adds a line to it.
    setIndicators((l) => [...l, { id: indId.current++, kind: item.kind as Indicator["kind"], period: item.period, style, visible: true }]);
    setIndSearch(false);
  };
  // "+ Add MA" inside the settings modal: same type as the one being edited, first unused common period.
  const addAnother = () => {
    const cur = indicators.find((x) => x.id === editId);
    const used = new Set(indicators.map((x) => x.period));
    const period = [20, 50, 100, 200, 9, 21, 10, 30].find((p) => !used.has(p)) ?? 20 + indicators.length * 5;
    const style = { color: PALETTE[(indicators.length + 1) % PALETTE.length], width: 2 };
    const id = indId.current++;
    setIndicators((l) => [...l, { id, kind: cur?.kind ?? 'sma', period, style, visible: true }]);
    setEditId(id);
  };
  const updateInd = (id: number, patch: Partial<Indicator>) =>
    setIndicators((l) => l.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const lineData = (vals: number[]) =>
    candles.flatMap((c, i) => (Number.isFinite(vals[i]) ? [{ time: toTime(c.ts), value: vals[i] }] : []));

  // Moving-average lines (one series per indicator).
  useEffect(() => {
    const s = lw.current;
    if (!s || !theme) return;
    const map = indSeries.current;
    const ids = new Set(indicators.map((i) => i.id));
    for (const [id, ser] of map) if (!ids.has(id)) { s.chart.removeSeries(ser); map.delete(id); }
    for (const ind of indicators) {
      let ser = map.get(ind.id);
      if (!ser) {
        ser = s.chart.addSeries(LineSeries, { lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
        map.set(ind.id, ser);
      }
      ser.applyOptions({ color: ind.style.color, lineWidth: lineWidth(ind.style.width + (`ma:${ind.id}` === selInd ? 1 : 0)), visible: ind.visible });
      ser.setData(lineData(series[ind.id] ?? []));
    }
  }, [indicators, series, selInd, theme]); // eslint-disable-line react-hooks/exhaustive-deps

  // MA Auto: the fast (green) and slow (red) lines.
  useEffect(() => {
    const s = lw.current;
    if (!s || !theme) return;
    if (!maLines) {
      for (const ser of maSeries.current) s.chart.removeSeries(ser);
      maSeries.current = [];
      return;
    }
    if (!maSeries.current.length) {
      maSeries.current = [theme.down, theme.up].map((color) =>
        s.chart.addSeries(LineSeries, { color, lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false }),
      );
    }
    maSeries.current[0].applyOptions({ color: theme.down });
    maSeries.current[1].applyOptions({ color: theme.up });
    maSeries.current[0].setData(lineData(maLines.slow));
    maSeries.current[1].setData(lineData(maLines.fast));
  }, [maLines, theme]); // eslint-disable-line react-hooks/exhaustive-deps

  // Extra panes under the price chart: Gain / Loss, then MACD.
  useEffect(() => {
    const s = lw.current;
    if (!s || !theme) return;
    const ps = paneSeries.current;
    for (const k of ['gl', 'hist', 'macd', 'sig'] as const) {
      const ser = ps[k];
      if (ser) { s.chart.removeSeries(ser); ps[k] = null; }
    }
    const quiet = { priceLineVisible: false, crosshairMarkerVisible: false } as const;
    const zero = { price: 0, color: theme.muted, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' } as const;
    let pane = 1;
    if (gainLoss) {
      ps.gl = s.chart.addSeries(BaselineSeries, {
        baseValue: { type: 'price', price: 0 },
        topLineColor: theme.up, topFillColor1: withAlpha(theme.up, 0.28), topFillColor2: withAlpha(theme.up, 0.04),
        bottomLineColor: theme.down, bottomFillColor1: withAlpha(theme.down, 0.04), bottomFillColor2: withAlpha(theme.down, 0.28),
        lineWidth: 2, title: 'Gain / Loss', ...quiet,
        priceFormat: { type: 'custom', minMove: 0.01, formatter: (v: number) => `${sgn(v)}${v.toFixed(2)}%` },
      }, pane++);
      ps.gl.createPriceLine(zero);
    }
    if (macdOn) {
      ps.hist = s.chart.addSeries(HistogramSeries, { lastValueVisible: false, priceLineVisible: false }, pane);
      ps.macd = s.chart.addSeries(LineSeries, { color: theme.line, lineWidth: 2, title: 'MACD', ...quiet }, pane);
      ps.sig = s.chart.addSeries(LineSeries, { color: SIGNAL_COLOR, lineWidth: 2, title: 'Signal', ...quiet }, pane);
      ps.macd.createPriceLine(zero);
    }
    s.chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? PRICE_STRETCH : 1));
  }, [gainLoss, macdOn, theme]);

  useEffect(() => {
    const ps = paneSeries.current;
    const th = colors.current;
    if (!th) return;
    if (ps.gl && n) {
      const base = candles[0].o;
      ps.gl.setData(candles.map((c) => ({ time: toTime(c.ts), value: ((c.c - base) / base) * 100 })));
    }
    if (macdData && ps.hist && ps.macd && ps.sig) {
      ps.hist.setData(candles.flatMap((c, i) => (Number.isFinite(macdData.hist[i])
        ? [{ time: toTime(c.ts), value: macdData.hist[i], color: withAlpha(macdData.hist[i] >= 0 ? th.up : th.down, 0.55) }] : [])));
      ps.macd.setData(lineData(macdData.macd));
      ps.sig.setData(lineData(macdData.signal));
    }
  }, [candles, macdData, gainLoss, macdOn, theme]); // eslint-disable-line react-hooks/exhaustive-deps

  // Support / resistance lines.
  useEffect(() => {
    const s = lw.current;
    if (!s || !theme) return;
    for (const { ser, line } of priceLines.current) ser.removePriceLine(line);
    priceLines.current = [];
    for (const lv of [...levels, ...latest]) {
      const options = {
        price: lv.price,
        color: lv.kind === 'support' ? theme.up : theme.down,
        lineWidth: 1 as const,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `${lv.kind === 'support' ? 'S' : 'R'}${lv.touches > 1 ? ` · ${lv.touches}` : ''}`,
      };
      for (const ser of [s.candle, s.area] as ISeriesApi<SeriesType>[]) priceLines.current.push({ ser, line: ser.createPriceLine(options) });
    }
  }, [levels, latest, theme]);


  // Signal markers: power candles, open-candle breakouts and the MA crossovers.
  useEffect(() => {
    const s = lw.current;
    if (!s || !theme) return;
    const list: SeriesMarker<Time>[] = [];
    const tips = new Map<string, string>();
    const when = (i: number) => fmtCandleTime(candles[i].ts, intraday, true);
    const add = (id: string, i: number, buy: boolean, color: string, text: string, tipText: string) => {
      list.push({ id, time: toTime(candles[i].ts), position: buy ? 'belowBar' : 'aboveBar', shape: buy ? 'arrowUp' : 'arrowDown', color, text });
      tips.set(id, tipText);
    };
    for (const b of bigCandles) {
      const buy = b.dir > 0;
      add(`bc${b.i}`, b.i, buy, buy ? bcSet.buyColor : bcSet.sellColor, bcSet.labels ? (buy ? 'BUY' : 'SELL') : '', `${buy ? 'BUY' : 'SELL'} · power candle · ${when(b.i)}`);
    }
    for (const b of openBreaks) {
      const buy = b.dir > 0;
      add(`ob${b.i}`, b.i, buy, buy ? bcSet.buyColor : bcSet.sellColor, buy ? 'ORB BUY' : 'ORB SELL', `${buy ? 'BUY' : 'SELL'} · open candle breakout · ${when(b.i)}`);
    }
    for (const i of candleMarks) {
      const id = `cm${i}`;
      const nth = candles.length - 1 - i; // candles back from the newest: newest mark = 0, then N, 2N, ...
      list.push({ id, time: toTime(candles[i].ts), position: 'aboveBar', shape: 'circle', color: theme.line, text: String(nth) });
      tips.set(id, `${nth ? `${nth} candles back` : 'Newest candle'} (mark every ${gapSet.candles}) · ${when(i)}`);
    }
    for (const p of structure) {
      const high = p.kind === 'HH' || p.kind === 'LH';
      const bull = p.kind === 'HH' || p.kind === 'HL';
      const id = `ms${p.kind}${p.i}`;
      list.push({ id, time: toTime(candles[p.i].ts), position: high ? 'aboveBar' : 'belowBar', shape: 'circle', color: bull ? theme.up : theme.down, text: p.kind });
      tips.set(id, `${p.kind} · ${{ HH: 'higher high', HL: 'higher low', LH: 'lower high', LL: 'lower low' }[p.kind]} ${fmtNum(p.price)} · ${when(p.i)}`);
    }
    if (maLines) {
      for (const c of maLines.marks) {
        const up = c.dir > 0;
        add(`ma${c.i}`, c.i, up, up ? theme.up : theme.down, '', `${maSet.kind.toUpperCase()} ${maSet.fast} crossed ${up ? 'above' : 'below'} ${maSet.kind.toUpperCase()} ${maSet.slow} · ${when(c.i)}`);
      }
    }
    for (const c of crosses) {
      const up = c.dir > 0;
      add(`x${c.i}`, c.i, up, up ? theme.up : theme.down, '', `${c.fast.kind.toUpperCase()} ${c.fast.period} crossed ${up ? 'above' : 'below'} ${c.slow.kind.toUpperCase()} ${c.slow.period} · ${when(c.i)}`);
    }
    list.sort((a, b) => (a.time as number) - (b.time as number));
    tipById.current = tips;
    for (const m of s.markers) m.setMarkers(list);
  }, [bigCandles, openBreaks, structure, candleMarks, gapSet.candles, maLines, crosses, bcSet, maSet.kind, maSet.fast, maSet.slow, candles, intraday, theme]);


  // ── drawing tools ──
  // Drawings are chart primitives (see drawingPrimitive.ts). This block keeps one primitive per drawing in sync with
  // React state, and turns pointer events on the plot into "place a point" / "select" / "drag a point or the line".
  const prims = useRef(new Map<number, DrawingPrimitive>());
  const preview = useRef<DrawingPrimitive | null>(null);
  const hostSeries = useRef<ISeriesApi<SeriesType> | null>(null); // the series the primitives are attached to
  // Latest state for the pointer handlers below (they are bound once).
  const dr = useRef({ tool, pending, drawings, sel, lastStyle, key });
  dr.current = { tool, pending, drawings, sel, lastStyle, key };
  live.current.candles = candles;

  const setDrawings = (fn: (d: Drawing[]) => Drawing[]) => {
    const k = dr.current.key;
    setStore((s) => ({ ...s, [k]: fn(s[k] ?? []) }));
  };
  const cancelTool = () => { setTool(null); setPending([]); setCursor(null); };
  const chooseTool = (t: Tool | null) => { setTool(t); setPending([]); setCursor(null); setSel(null); };

  useEffect(() => {
    const s = lw.current;
    if (!s || !theme) return;
    const target: ISeriesApi<SeriesType> = type === 'candle' ? s.candle : s.area;
    const all = () => [...prims.current.values(), ...(preview.current ? [preview.current] : [])];
    if (hostSeries.current !== target) {
      for (const p of all()) { hostSeries.current?.detachPrimitive(p); target.attachPrimitive(p); }
      hostSeries.current = target;
    }
    const base = { surface: theme.surface, formatPrice: fmtNum, cursor: null, preview: false };
    const ids = new Set(drawings.map((d) => d.id));
    for (const [id, p] of prims.current) if (!ids.has(id)) { target.detachPrimitive(p); prims.current.delete(id); }
    for (const d of drawings) {
      let p = prims.current.get(d.id);
      if (!p) {
        p = new DrawingPrimitive(d, (ts) => slotOfTs(live.current.candles, ts), { ...base, selected: false, hidden: false });
        target.attachPrimitive(p);
        prims.current.set(d.id, p);
      }
      p.set(d, { ...base, selected: d.id === sel, hidden: hideDraw });
    }
    // The shape being drawn: its placed points plus the pointer.
    if (tool && pending.length) {
      const shape: Drawing = { id: -1, kind: tool, pts: pending, style: lastStyle };
      if (!preview.current) {
        preview.current = new DrawingPrimitive(shape, (ts) => slotOfTs(live.current.candles, ts), { ...base, selected: false, hidden: false });
        target.attachPrimitive(preview.current);
      }
      preview.current.set(shape, { ...base, preview: true, cursor, hidden: hideDraw });
    } else if (preview.current) {
      target.detachPrimitive(preview.current);
      preview.current = null;
    }
  }, [drawings, sel, hideDraw, type, theme, tool, pending, cursor, lastStyle]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pointer interaction on the plot (price pane).
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const rel = (e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const inPlot = (p: { x: number; y: number }) => {
      const s = lw.current;
      if (!s) return false;
      const size = s.chart.paneSize(0);
      return p.x >= 0 && p.y >= 0 && p.x <= size.width && p.y <= size.height;
    };
    const slotAt = (x: number) => lw.current?.chart.timeScale().coordinateToLogical(x) ?? null;
    const priceAt = (y: number) => (hostSeries.current ? hostSeries.current.coordinateToPrice(y) : null);
    const ptAt = (p: { x: number; y: number }): Pt | null => {
      const slot = slotAt(p.x);
      const price = priceAt(p.y);
      return slot == null || price == null ? null : { ts: tsOfSlot(live.current.candles, slot), price };
    };
    // A handle of the selected drawing wins over any line body.
    const hitAt = (p: { x: number; y: number }): { id: number; idx: number | null } | null => {
      const cur = dr.current.sel != null ? prims.current.get(dr.current.sel) : undefined;
      const idx = cur?.handleAt(p.x, p.y);
      if (cur && idx != null) return { id: cur.drawing.id, idx };
      for (const prim of prims.current.values()) if (!dr.current.tool && !prim.paint.hidden && prim.onLine(p.x, p.y)) return { id: prim.drawing.id, idx: null };
      return null;
    };

    let down: { x: number; y: number; moved: boolean } | null = null;
    let edit: { id: number; idx: number | null; slot: number; price: number; orig: Pt[] } | null = null;
    let block = false; // swallow the mouse / touch events that follow a pointerdown we handled, so the chart does not pan

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || !e.isPrimary || !live.current.n) return;
      const p = rel(e);
      if (!inPlot(p)) return;
      down = { x: e.clientX, y: e.clientY, moved: false };
      if (dr.current.tool) return; // a click places a point (on release); dragging still pans the chart
      const hit = hitAt(p);
      if (!hit) return;
      const drawing = dr.current.drawings.find((d) => d.id === hit.id);
      const pt = ptAt(p);
      const slot = slotAt(p.x);
      if (!drawing || !pt || slot == null) return;
      block = true;
      e.stopPropagation();
      e.preventDefault();
      setSel(hit.id);
      edit = { id: hit.id, idx: hit.idx, slot, price: pt.price, orig: drawing.pts.map((q) => ({ ...q })) };
    };
    const onMove = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 3) down.moved = true;
      const p = rel(e);
      const ed = edit;
      if (ed) {
        const pt = ptAt(p);
        const slot = slotAt(p.x);
        if (!pt || slot == null) return;
        const c = live.current.candles;
        setDrawings((ds) =>
          ds.map((d) => {
            if (d.id !== ed.id) return d;
            if (ed.idx != null) return { ...d, pts: d.pts.map((q, i) => (i === ed.idx ? pt : q)) };
            const dSlot = slot - ed.slot;
            const dPrice = pt.price - ed.price;
            return { ...d, pts: ed.orig.map((q) => ({ ts: tsOfSlot(c, slotOfTs(c, q.ts) + dSlot), price: q.price + dPrice })) };
          }),
        );
        return;
      }
      if (dr.current.tool && dr.current.pending.length) setCursor(inPlot(p) ? p : null);
    };
    const onUp = (e: PointerEvent) => {
      const wasEdit = edit;
      const d0 = down;
      edit = null;
      down = null;
      block = false;
      if (wasEdit || !d0 || d0.moved) return; // it was a drag, not a click
      const p = rel(e);
      if (!inPlot(p)) return;
      const d = dr.current;
      if (d.tool) {
        const pt = ptAt(p);
        if (!pt) return;
        const pts = [...d.pending, pt];
        if (pts.length >= NEED[d.tool]) {
          const id = nextId.current++;
          const kind = d.tool;
          setDrawings((ds) => [...ds, { id, kind, pts, style: { ...d.lastStyle } }]);
          setSel(id);
          cancelTool();
        } else {
          setPending(pts);
          setCursor(p);
        }
      } else {
        setSel(null); // clicked empty space → deselect
      }
    };
    const stop = (e: Event) => { if (block) e.stopPropagation(); };
    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('mousedown', stop, true);
    el.addEventListener('touchstart', stop, { capture: true, passive: true });
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('mousedown', stop, true);
      el.removeEventListener('touchstart', stop, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Del removes the selected drawing, Esc cancels the active tool.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/input|textarea|select/i.test((e.target as HTMLElement)?.tagName ?? '')) return;
      if (e.key === 'Escape') { cancelTool(); setSel(null); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel != null) {
        setDrawings((ds) => ds.filter((d) => d.id !== sel));
        setSel(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // re-bound every render so it always sees the latest state

  // Switching stock: abandon half-drawn shapes.
  useEffect(() => { cancelTool(); setSel(null); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drawing primitives belong to the chart, which is torn down on unmount.
  useEffect(() => () => { prims.current.clear(); preview.current = null; hostSeries.current = null; }, []);

  // Style bar: edits the selected drawing, or the style the next drawing will get.
  const applyStyle = (st: Style) => {
    setLastStyle(st);
    if (selected && !tool) setDrawings((ds) => ds.map((d) => (d.id === selected.id ? { ...d, style: st } : d)));
  };
  const styleShown = !tool && selected ? selected.style : lastStyle;
  const deleteSelected = () => { if (selected) { setDrawings((ds) => ds.filter((d) => d.id !== selected.id)); setSel(null); } };
  const clearAll = () => {
    if (drawings.length && window.confirm(`Remove all ${drawings.length} drawing${drawings.length === 1 ? '' : 's'} on this stock?`)) {
      setDrawings(() => []);
      setSel(null);
    }
  };

  // ── render ──
  // Which candle the header describes: the one under the crosshair, else the latest.
  let hoverIdx = -1;
  if (hoverTs != null && n) {
    let a = 0, b = n - 1;
    while (a < b) { const m = (a + b) >> 1; if (candles[m].ts < hoverTs) a = m + 1; else b = m; }
    if (candles[a].ts === hoverTs) hoverIdx = a;
  }
  const shownIdx = hoverIdx >= 0 ? hoverIdx : n - 1;
  const shown = n ? candles[shownIdx] : null;

  let header: React.ReactNode = null;
  if (shown) {
    const prevClose = shownIdx > 0 ? candles[shownIdx - 1].c : shown.o;
    const chg = shown.c - prevClose;
    const chgPct = prevClose ? (chg / prevClose) * 100 : 0;
    const glPct = gainLoss ? ((shown.c - candles[0].o) / candles[0].o) * 100 : 0;
    const hasLegend = indicators.length > 0 || srOn || !!maLines || gainLoss || !!macdData;
    header = (
      <div className="tv-info">
        <div className="tv-title">
          {title && <b>{title}</b>}
          <span className="tv-big">{fmtNum(shown.c)}</span>
          <span className={`chart-chg ${chg >= 0 ? 'up' : 'down'}`}>
            {chg >= 0 ? '▲' : '▼'} {fmtNum(Math.abs(chg))} ({Math.abs(chgPct).toFixed(2)}%)
          </span>
          <span className="chart-sub">{fmtCandleTime(shown.ts, intraday, true)}{tip ? ` · ${tip}` : ''}</span>
        </div>
        <div className="chart-ohlc">
          <span>O <b>{fmtNum(shown.o)}</b></span>
          <span>H <b>{fmtNum(shown.h)}</b></span>
          <span>L <b>{fmtNum(shown.l)}</b></span>
          <span>C <b>{fmtNum(shown.c)}</b></span>
          <span>Vol <b>{fmtVol(shown.v)}</b></span>
          <span>{n.toLocaleString('en-IN')} candles</span>
        </div>
        {hasLegend && (
          <div className="ind-legend">
            {srOn && (
              <div className={`ind-item${srVisible ? '' : ' off'}`}>
                <span className="ind-label"><b>Support &amp; Resistance</b></span>
                <b>{srVisible ? `${levels.length} levels` : ''}</b>
                <span className="ind-btns">
                  <button type="button" title={srVisible ? 'Hide' : 'Show'} aria-label={srVisible ? 'Hide' : 'Show'}
                    onClick={() => setSrVisible((v) => !v)}>{srVisible ? '👁' : '🚫'}</button>
                  <button type="button" title="Remove" aria-label="Remove" onClick={() => setSrOn(false)}>✕</button>
                </span>
              </div>
            )}
            {maLines && (
              <div className="ind-item">
                <span className="ind-label"><b>MA Auto</b></span>
                <span className="ind-btns">
                  <button type="button" title="Turn off" aria-label="Turn off" onClick={() => { setMaOn(false); setMaTrade(false); }}>✕</button>
                </span>
              </div>
            )}
            {maLines && ([['fast', MA_FAST], ['slow', MA_SLOW]] as const).map(([w, col]) => (
              <div key={`maa-${w}`} className="ind-item ind-child">
                <i className="ind-dot" style={{ background: col }} />
                <span className="ind-label">{maSet.kind.toUpperCase()} {maSet[w]}</span>
                <b style={{ color: col }}>{Number.isFinite(maLines[w][shownIdx]) ? fmtNum(maLines[w][shownIdx]) : ''}</b>
              </div>
            ))}
            {indicators.length > 0 && (() => {
              const anyOn = indicators.some((i) => i.visible);
              return (
                <div className={`ind-item${anyOn ? '' : ' off'}`}>
                  <span className="ind-label"><b>Moving averages</b></span>
                  <span className="ind-btns">
                    <button type="button" title={anyOn ? 'Hide all' : 'Show all'} aria-label={anyOn ? 'Hide all' : 'Show all'}
                      onClick={() => setIndicators((l) => l.map((i) => ({ ...i, visible: !anyOn })))}>{anyOn ? '👁' : '🚫'}</button>
                    <button type="button" title="Customize" aria-label="Customize" onClick={() => setEditId(indicators[0].id)}>⚙</button>
                    <button type="button" title="Remove all" aria-label="Remove all" onClick={() => setIndicators([])}>✕</button>
                  </span>
                </div>
              );
            })()}
            {indicators.map((ind) => {
              const v = series[ind.id]?.[shownIdx];
              const key = `ma:${ind.id}`;
              return (
                <div key={key} className={`ind-item ind-child${ind.visible ? '' : ' off'}${key === selInd ? ' sel' : ''}`}
                  onClick={() => setSelInd(key === selInd ? null : key)}>
                  <i className="ind-dot" style={{ background: ind.style.color }} />
                  <span className="ind-label">{ind.kind.toUpperCase()} {ind.period}</span>
                  <b style={{ color: ind.visible ? ind.style.color : undefined }}>
                    {ind.visible && Number.isFinite(v) ? fmtNum(v) : ''}
                  </b>
                  <span className="ind-btns">
                    <button type="button" title={ind.visible ? 'Hide' : 'Show'} aria-label={ind.visible ? 'Hide' : 'Show'}
                      onClick={(e) => { e.stopPropagation(); updateInd(ind.id, { visible: !ind.visible }); }}>{ind.visible ? '👁' : '🚫'}</button>
                    <button type="button" title="Customize" aria-label="Customize" onClick={(e) => { e.stopPropagation(); setEditId(ind.id); }}>⚙</button>
                    <button type="button" title="Remove" aria-label="Remove"
                      onClick={(e) => { e.stopPropagation(); setIndicators((l) => l.filter((x) => x.id !== ind.id)); }}>✕</button>
                  </span>
                </div>
              );
            })}
            {gainLoss && (
              <div className="ind-item">
                <span className="ind-label"><b>Gain / Loss</b></span>
                <b style={{ color: glPct >= 0 ? 'var(--up)' : 'var(--down)' }}>{sgn(glPct)}{glPct.toFixed(2)}%</b>
              </div>
            )}
            {macdData && (
              <div className="ind-item">
                <span className="ind-label"><b>MACD 12, 26, 9</b></span>
                {Number.isFinite(macdData.macd[shownIdx]) && <b style={{ color: 'var(--line)' }}>{fmtM(macdData.macd[shownIdx])}</b>}
                {Number.isFinite(macdData.signal[shownIdx]) && <b style={{ color: SIGNAL_COLOR }}>{fmtM(macdData.signal[shownIdx])}</b>}
                {Number.isFinite(macdData.hist[shownIdx]) && (
                  <b style={{ color: macdData.hist[shownIdx] >= 0 ? 'var(--up)' : 'var(--down)' }}>{fmtM(macdData.hist[shownIdx])}</b>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="tv-chart">
      <DrawingToolbar tool={tool} onTool={chooseTool} disabled={!n} canDelete={!!selected} onDelete={deleteSelected}
        count={drawings.length} onClear={clearAll} hidden={hideDraw} onToggleHidden={() => setHideDraw((v) => !v)} />
      <div className="tv-plot">
      <div ref={host} className="tv-host" />
      {header}
      {toolbarSlot && createPortal(
        <>
        <ChartTypeSelect value={type} onChange={setType} />
        <button type="button" className="tv-latest" onClick={() => setIndSearch(true)} disabled={!n}
          title="Add indicator">ƒx Indicators{indicators.length + (srOn ? 1 : 0) ? ` (${indicators.length + (srOn ? 1 : 0)})` : ''}</button>
        {!atLive && n > 0 && (
          <button type="button" className="tv-latest"
            onClick={() => lw.current?.chart.timeScale().scrollToRealTime()}>Latest ›</button>
        )}
        </>,
        toolbarSlot,
      )}
      {signalsSlot && createPortal(
        <>
          <MenuItem icon={ICONS.candle} label="Power Candles" hint="Big body, small tails · Buy / Sell"
            role="switch" active={bcOn} trailing={<Switch on={bcOn} />}
            onClick={() => { setBcOn(!bcOn); if (!bcOn) setBcVisible(true); }} />
          {bcOn && (
            <div className="mi-sub">
              <span>{bcVisible ? `${bigCandles.filter((b) => b.dir > 0).length} buy · ${bigCandles.filter((b) => b.dir < 0).length} sell` : 'Hidden'}</span>
              <span className="mi-actions">
                <button type="button" title={bcVisible ? 'Hide' : 'Show'} aria-label={bcVisible ? 'Hide' : 'Show'}
                  onClick={() => setBcVisible((v) => !v)}>{bcVisible ? '👁' : '🚫'}</button>
                <button type="button" title="Customize" aria-label="Customize" onClick={() => setBcEdit(true)}>⚙</button>
              </span>
            </div>
          )}
          <MenuItem icon={ICONS.candle} label="Open Candle Breakout" hint="Close beyond first candle of the day · Buy / Sell (intraday)"
            role="switch" active={obOn} trailing={<Switch on={obOn} />}
            onClick={() => { setObOn(!obOn); if (!obOn) setObVisible(true); }} />
          {obOn && (
            <div className="mi-sub">
              <span>{!intraday ? 'Intraday intervals only' : obVisible ? `${openBreaks.filter((b) => b.dir > 0).length} buy · ${openBreaks.filter((b) => b.dir < 0).length} sell` : 'Hidden'}</span>
              <span className="mi-actions">
                <button type="button" title={obVisible ? 'Hide' : 'Show'} aria-label={obVisible ? 'Hide' : 'Show'}
                  onClick={() => setObVisible((v) => !v)}>{obVisible ? '👁' : '🚫'}</button>
              </span>
            </div>
          )}
          <MenuItem icon={ICONS.candle} label="Market Structure" hint="Higher high / higher low / lower high / lower low"
            role="switch" active={msOn} trailing={<Switch on={msOn} />}
            onClick={() => { setMsOn(!msOn); if (!msOn) setMsVisible(true); }} />
          {msOn && (
            <div className="mi-sub">
              <span>{msVisible ? `${structure.filter((p) => p.kind === 'HH').length} HH · ${structure.filter((p) => p.kind === 'HL').length} HL · ${structure.filter((p) => p.kind === 'LH').length} LH · ${structure.filter((p) => p.kind === 'LL').length} LL` : 'Hidden'}</span>
              <span className="mi-actions">
                <button type="button" title={msVisible ? 'Hide' : 'Show'} aria-label={msVisible ? 'Hide' : 'Show'}
                  onClick={() => setMsVisible((v) => !v)}>{msVisible ? '👁' : '🚫'}</button>
                <button type="button" title="Customize" aria-label="Customize" onClick={() => setMsEdit(true)}>⚙</button>
              </span>
            </div>
          )}
          <MenuItem icon={ICONS.candle} label="Candle Marks" hint="A mark on top of every Nth candle"
            role="switch" active={gapOn} trailing={<Switch on={gapOn} />}
            onClick={() => { setGapOn(!gapOn); if (!gapOn) setGapVisible(true); }} />
          {gapOn && (
            <div className="mi-sub">
              <span>{gapVisible ? `Every ${gapSet.candles} candles · ${candleMarks.length} marks` : 'Hidden'}</span>
              <span className="mi-actions">
                <button type="button" title={gapVisible ? 'Hide' : 'Show'} aria-label={gapVisible ? 'Hide' : 'Show'}
                  onClick={() => setGapVisible((v) => !v)}>{gapVisible ? '👁' : '🚫'}</button>
                <button type="button" title="Customize" aria-label="Customize" onClick={() => setGapEdit(true)}>⚙</button>
              </span>
            </div>
          )}
        </>,
        signalsSlot,
      )}
      {autoSlot && createPortal(
        <MaAutoPanel settings={maSet} onChange={(p) => setMaSet((s) => ({ ...s, ...p }))}
          on={maOn} onToggle={() => { if (maOn) setMaTrade(false); setMaOn(!maOn); }}
          trading={maTrade} onTrading={() => setMaTrade((v) => !v)} status={maStatus}
          items={exitItems} exitOid={maExitOid} onExitOid={setMaExitOid}
          price={candles.length ? candles[candles.length - 1].c : null} />,
        autoSlot,
      )}
      <PowerCandleSettings open={bcEdit} settings={bcSet} onClose={() => setBcEdit(false)}
        onApply={setBcSet} />
      <MarketStructureSettings open={msEdit} settings={msSet} onClose={() => setMsEdit(false)}
        onApply={setMsSet} />
      <CandleMarkSettings open={gapEdit} settings={gapSet} onClose={() => setGapEdit(false)}
        onApply={setGapSet} />
      <IndicatorSearch open={indSearch} onClose={() => setIndSearch(false)} onPick={pickInd} />
      <IndicatorSettings
        indicators={indicators}
        editId={editId}
        onSelect={setEditId}
        onAdd={addAnother}
        crossOn={crossOn}
        onChange={(patch) => editId != null && updateInd(editId, patch)}
        onCross={setCrossOn}
        onDelete={() => {
          const rest = indicators.filter((x) => x.id !== editId);
          setIndicators(rest);
          setEditId(rest.length ? rest[rest.length - 1].id : null); // fall back to another MA, or close
        }}
        onClose={() => setEditId(null)}
      />
      {(tool || selected) && (
        <Movable id="style" className="tv-style">
          <span>{tool ? 'New line style' : 'Line style'}</span>
          <StyleControls style={styleShown} onChange={applyStyle} />
        </Movable>
      )}
      {tool && <div className="tv-hint">Click to place point {pending.length + 1} of {NEED[tool]} · Esc to cancel</div>}
      {selected && !tool && <div className="tv-hint">Drag a point to reshape · drag the line to move · Delete to remove</div>}
      {loading && n > 0 && <div className="tv-loading">Loading older data…</div>}
      {!n && <div className="tv-empty">{loading ? 'Loading…' : 'No candles to show.'}</div>}
      </div>
    </div>
  );
}
