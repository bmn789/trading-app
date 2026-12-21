import { createPortal } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Movable from './Movable';
import StyleControls, { PALETTE, type Style } from './StyleControls';
import ChartTypeSelect from './ChartTypeSelect';
import { ICONS, MenuItem, Switch } from './MenuItem';
import { IndicatorSearch, IndicatorSettings, PowerCandleSettings, type CatalogItem, type Indicator } from './IndicatorModals';
import { loadChartState, saveChartState, type Drawing, type Pt, type Tool } from '../lib/chartStore';
import { findLatestLevels, findLevels } from '../lib/supportResistance';
import { findOpenBreakouts, findPowerCandles } from '../lib/candlePatterns';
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

const NEED: Record<Tool, number> = { h: 1, line2: 2, line3: 3 };
const TOOLS: { id: Tool; label: string; tip: string }[] = [
  { id: 'h', label: '─', tip: 'Horizontal line (1 click)' },
  { id: 'line2', label: '╱', tip: 'Trend line (2 points)' },
  { id: 'line3', label: '⩘', tip: '3-point line (3 points)' },
];

const M = { top: 8, right: 68, bottom: 26, left: 0 };
const VOL_FRAC = 0.14;
const GL_FRAC = 0.2; // share of the plot height taken by the Gain / Loss pane
const MACD_FRAC = 0.2; // ... and by the MACD pane
const RIGHT_PAD = 8; // empty slots allowed after the last candle
const MIN_STEP = 0.15; // fewest pixels per candle when zoomed out (was 1.5: now ~10x more candles fit on screen)
const DENSE_STEP = 2; // below this many pixels per candle, candles are drawn merged (4 paths, not 3 shapes each)
const LOAD_TRIGGER = 15; // fetch older data when this many slots (or fewer) remain on the left

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// Pan limits: the first / last candle may be dragged until it sits in the middle of the plot.
const minRight = (pw: number, step: number) => pw / (2 * step);
const maxRight = (len: number, pw: number, step: number) => len + pw / (2 * step);
const fmtDate = (ts: number, intraday: boolean, long = false) =>
  new Date(ts * 1000).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour12: false,
    day: '2-digit',
    month: 'short',
    ...(long || !intraday ? { year: '2-digit' } : {}),
    ...(intraday ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
const fmtNum = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtVol = (n: number) =>
  n >= 1e7 ? `${(n / 1e7).toFixed(2)}Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(2)}L` : n.toLocaleString('en-IN');

export default function StockChart({ candles, intraday, loading, canLoadOlder, onNeedOlder, title, stock, interval, drawKey, toolbarSlot, signalsSlot, onSignalsActive, autoSlot, onAutoActive, gainLoss, macd: macdOn, latestLevels }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gid = useId().replace(/:/g, '');
  const [size, setSize] = useState({ w: 900, h: 560 });
  const [saved] = useState(loadChartState); // restored once, on mount
  const [type, setType] = useState(saved.chartType);
  // step = pixels per candle slot, right = slot index at the right edge of the plot
  const [view, setView] = useState({ step: 9, right: 0 });
  const [hover, setHover] = useState<number | null>(null);
  // Manual price range (null = auto-fit to the visible candles, like TradingView's "A" mode).
  const [pr, setPr] = useState<{ lo: number; hi: number } | null>(null);
  const [axisHover, setAxisHover] = useState(false);
  // Price range currently on screen, so wheel/drag on the price axis can start from it.
  const range = useRef({ lo: 0, hi: 1, priceH: 1 });

  // Drawing tools
  const [tool, setTool] = useState<Tool | null>(null);
  const [pending, setPending] = useState<Pt[]>([]);
  const [ptr, setPtr] = useState<{ x: number; y: number } | null>(null);
  const [store, setStore] = useState<Record<string, Drawing[]>>(saved.drawings);
  const [sel, setSel] = useState<number | null>(null);
  const [selInd, setSelInd] = useState<string | null>(null); // 'ma:<id>' | 'tb:<id>' // indicator highlighted in the legend
  const key = drawKey ?? '';
  const drawings = store[key] ?? [];
  const selected = drawings.find((d) => d.id === sel) ?? null;
  const setDrawings = (fn: (d: Drawing[]) => Drawing[]) => setStore((s) => ({ ...s, [key]: fn(s[key] ?? []) }));
  const nextId = useRef(1 + Math.max(0, ...Object.values(saved.drawings).flat().map((d) => d.id)));
  // One shared style (colour + thickness) used for new drawings; selected drawings and indicators edit their own copy.
  const [lastStyle, setLastStyle] = useState<Style>(saved.lastStyle);
  const [indicators, setIndicators] = useState<Indicator[]>(saved.indicators);
  const [crossOn, setCrossOn] = useState(saved.crossOn);
  const [srOn, setSrOn] = useState(saved.srOn);
  const [srVisible, setSrVisible] = useState(saved.srVisible);
  const [bcOn, setBcOn] = useState(saved.bcOn);
  const [bcVisible, setBcVisible] = useState(saved.bcVisible);
  const [bcSet, setBcSet] = useState(saved.bcSettings);
  const [bcEdit, setBcEdit] = useState(false); // Power Candles settings modal
  const [obOn, setObOn] = useState(saved.obOn);
  const [maSet, setMaSet] = useState<MaAutoSettings>(saved.maAuto);
  const [maOn, setMaOn] = useState(saved.maOn); // draw the two MAs + their crossovers
  const [maTrade, setMaTrade] = useState(false); // place paper orders on crossovers; never restored, always starts off
  const [maStatus, setMaStatus] = useState<MaStatus>(null);
  useEffect(() => onSignalsActive?.(bcOn || obOn), [bcOn, obOn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onAutoActive?.(maOn), [maOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const [obVisible, setObVisible] = useState(saved.obVisible);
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
  // Remember the chart setup. Drawings change on every pointer-move while being dragged, so write after a short pause.
  useEffect(() => {
    const t = setTimeout(
      () => saveChartState({ chartType: type, indicators, crossOn, srOn, srVisible, bcOn, bcVisible, bcSettings: bcSet, obOn, obVisible, maOn, maAuto: maSet, drawings: store, lastStyle }),
      300,
    );
    return () => clearTimeout(t);
  }, [type, indicators, crossOn, srOn, srVisible, bcOn, bcVisible, bcSet, obOn, obVisible, maOn, maSet, store, lastStyle]);

  // ── MA Auto: paper-trade when the fast MA crosses the slow one (on the last closed candle) ──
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
      if (h.code === stock.code) out.push({ oid: h.oid, kind: 'delivery', label: `#${h.oid} · Delivery · ${h.qty} @ ${inr(h.avg)}`, qty: h.qty, entry: h.avg });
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
    const time = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });

    void (async () => {
      try {
        const acc = await fetchAccount(); // latest holdings from the database, not this tab's cached copy
        const pos = acc.positions.find((p) => p.code === st.code);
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
          else if ((h || s?.long) && buy) { setMaStatus({ kind: 'info', text: `Buy signal ignored (waiting for a sell signal to exit #${exitOid})` }); return; }
          else if (s && !s.long && !buy) { setMaStatus({ kind: 'info', text: `Sell signal ignored (waiting for a buy signal to exit #${exitOid})` }); return; }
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
  // Dragging an existing drawing: idx = which point (null = move the whole drawing)
  const edit = useRef<{ id: number; idx: number | null; slot: number; price: number; orig: Pt[] } | null>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null); // crosshair follows the pointer
  const [overDraw, setOverDraw] = useState(false);

  const n = candles.length;
  const plotW = Math.max(100, size.w - M.left - M.right);
  const plotH = Math.max(100, size.h - M.top - M.bottom);

  // Latest values for the native wheel listener and effects.
  const live = useRef({ plotW, n, onNeedOlder, canLoadOlder, loading });
  live.current = { plotW, n, onNeedOlder, canLoadOlder, loading };
  const interacted = useRef(false);
  const drag = useRef<{ x: number; y: number; right: number; axis: boolean; lo: number; hi: number; moved: boolean } | null>(null);
  const prev = useRef<{ first: number | null; last: number; n: number }>({ first: null, last: 0, n: 0 });

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Fresh load → jump to latest; older candles prepended → shift so the view doesn't move.
  useLayoutEffect(() => {
    if (!n) { prev.current.first = null; setHover(null); setPr(null); return; }
    const first = candles[0].ts;
    if (prev.current.first === null) {
      setView((v) => ({ ...v, right: n + RIGHT_PAD }));
    } else if (first < prev.current.first) {
      const k = candles.findIndex((c) => c.ts >= (prev.current.first as number));
      setView((v) => ({ ...v, right: v.right + (k < 0 ? n : k) }));
    } else if (n > prev.current.n && candles[n - 1].ts > prev.current.last) {
      // Live candle appended: keep following only if the user was already looking at the latest candle.
      const added = n - prev.current.n;
      const was = prev.current.n + RIGHT_PAD;
      setView((v) => (Math.abs(v.right - was) < 0.5 ? { ...v, right: v.right + added } : v));
    }
    prev.current.first = first;
    prev.current.last = candles[n - 1].ts;
    prev.current.n = n;
  }, [candles]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wheel = zoom around the cursor (needs a non-passive native listener).
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { plotW: pw, n: len } = live.current;
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left - M.left;
      if (mx > pw) {
        // Wheel over the price axis: expand / collapse the price range around the cursor.
        const { lo, hi, priceH } = range.current;
        const p = hi - ((e.clientY - rect.top - M.top) / priceH) * (hi - lo);
        const k = Math.exp(e.deltaY * 0.0015);
        setPr({ lo: p - (p - lo) * k, hi: p + (hi - p) * k });
        return;
      }
      const f = Math.exp(-e.deltaY * 0.0015);
      interacted.current = true;
      setView((v) => {
        const left = v.right - pw / v.step;
        const idx = left + mx / v.step;
        const step = clamp(v.step * f, MIN_STEP, 48);
        const nleft = idx - mx / step;
        return { step, right: clamp(nleft + pw / step, minRight(pw, step), maxRight(len, pw, step)) };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const left = view.right - plotW / view.step;

  // User scrolled near the oldest loaded candle → ask the parent for the next window.
  useEffect(() => {
    if (!interacted.current) return;
    interacted.current = false;
    const l = live.current;
    if (l.n && l.canLoadOlder && !l.loading && left < LOAD_TRIGGER) l.onNeedOlder();
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drawings are stored as (timestamp, price). These map between timestamps and fractional candle slots,
  // extrapolating past both ends so points can be placed in the empty space too.
  const dt = n > 1 ? Math.max(1, candles[n - 1].ts - candles[n - 2].ts) : 60;
  const slotOfTs = (ts: number) => {
    if (!n) return 0;
    if (ts <= candles[0].ts) return (ts - candles[0].ts) / dt;
    if (ts >= candles[n - 1].ts) return n - 1 + (ts - candles[n - 1].ts) / dt;
    let a = 0, b = n - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (candles[m].ts <= ts) a = m; else b = m; }
    return a + (ts - candles[a].ts) / (candles[b].ts - candles[a].ts);
  };
  const tsOfSlot = (sl: number) => {
    if (sl <= 0) return candles[0].ts + sl * dt;
    if (sl >= n - 1) return candles[n - 1].ts + (sl - (n - 1)) * dt;
    const a = Math.floor(sl);
    return candles[a].ts + (sl - a) * (candles[a + 1].ts - candles[a].ts);
  };
  // pixel (relative to the svg) <-> data point
  const ptFromPx = (px: number, py: number): Pt => {
    const { lo, hi, priceH } = range.current;
    return {
      ts: tsOfSlot(left + (px - M.left) / view.step - 0.5),
      price: hi - ((py - M.top) / priceH) * (hi - lo),
    };
  };
  const pxX = (pt: Pt) => M.left + (slotOfTs(pt.ts) + 0.5 - left) * view.step;
  const pxY = (pt: Pt) => {
    const { lo, hi, priceH } = range.current;
    return M.top + ((hi - pt.price) / (hi - lo)) * priceH;
  };
  // drawing -> segments in pixels (for hit-testing)
  const segmentsOf = (d: Drawing): [number, number, number, number][] => {
    if (d.kind === 'h') return [[M.left, pxY(d.pts[0]), M.left + plotW, pxY(d.pts[0])]];
    const seg = (a: Pt, b: Pt): [number, number, number, number] => [pxX(a), pxY(a), pxX(b), pxY(b)];
    return d.pts.slice(1).map((p, i) => seg(d.pts[i], p));
  };
  // draggable handle positions (pixels) of a drawing; the vertical line has none (drag its body)
  const handlesOf = (d: Drawing) => (d.kind === 'h' ? [] : d.pts.map((p) => [pxX(p), pxY(p)] as [number, number]));
  // what is under (px, py)? a handle of the selected drawing wins over any line body
  const hitTest = (px: number, py: number): { id: number; idx: number | null } | null => {
    const cur = drawings.find((d) => d.id === sel);
    if (cur) {
      const hs = handlesOf(cur);
      for (let i = 0; i < hs.length; i++) if (Math.hypot(px - hs[i][0], py - hs[i][1]) < 10) return { id: cur.id, idx: i };
    }
    let best: { id: number; idx: number | null } | null = null;
    let bestD = 7;
    for (const dr of drawings) {
      for (const sg of segmentsOf(dr)) {
        const dist = distToSeg(px, py, sg);
        if (dist < bestD) { bestD = dist; best = { id: dr.id, idx: null }; }
      }
    }
    return best;
  };
  const distToSeg = (px: number, py: number, [x1, y1, x2, y2]: number[]) => {
    const dx = x2 - x1, dy = y2 - y1;
    const t = dx || dy ? clamp(((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };

  const cancelTool = () => { setTool(null); setPending([]); setPtr(null); };
  const chooseTool = (t: Tool | null) => { setTool(t); setPending([]); setPtr(null); setSel(null); };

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

  const i0 = Math.max(0, Math.floor(left) - 1);
  const i1 = Math.min(n - 1, Math.ceil(view.right));
  const vis = n && i1 >= i0 ? candles.slice(i0, i1 + 1) : [];

  const slotOfPx = (px: number) => left + (px - M.left) / view.step - 0.5;

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const axis = px - M.left > plotW; // started on the price axis
    setMouse(null);
    if (!tool && !axis && n) {
      const hit = hitTest(px, py);
      if (hit) {
        const dr = drawings.find((d) => d.id === hit.id)!;
        const pt = ptFromPx(px, py);
        setSel(hit.id);
        setSelInd(null);
        edit.current = { id: hit.id, idx: hit.idx, slot: slotOfPx(px), price: pt.price, orig: dr.pts.map((q) => ({ ...q })) };
        return;
      }
    }
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      right: view.right,
      axis,
      lo: range.current.lo,
      hi: range.current.hi,
      moved: false,
    };
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // reshape / move an existing drawing
    const ed = edit.current;
    if (ed) {
      const pt = ptFromPx(px, py);
      setDrawings((ds) =>
        ds.map((d) => {
          if (d.id !== ed.id) return d;
          if (ed.idx != null) return { ...d, pts: d.pts.map((q, i) => (i === ed.idx ? pt : q)) };
          const dSlot = slotOfPx(px) - ed.slot;
          const dPrice = pt.price - ed.price;
          return {
            ...d,
            pts: ed.orig.map((q) => ({ ts: tsOfSlot(slotOfTs(q.ts) + dSlot), price: q.price + dPrice })),
          };
        }),
      );
      return;
    }

    const d = drag.current;
    if (d) {
      const dy = e.clientY - d.y;
      if (Math.abs(dy) + Math.abs(e.clientX - d.x) > 3) d.moved = true;
      if (d.axis) {
        // Drag the price axis: stretch (down) / squash (up) the price range around its centre.
        const mid = (d.lo + d.hi) / 2;
        const half = ((d.hi - d.lo) / 2) * Math.exp(-dy * 0.005);
        setPr({ lo: mid - half, hi: mid + half });
        return;
      }
      const dx = e.clientX - d.x;
      interacted.current = true;
      setView((v) => ({ ...v, right: clamp(d.right - dx / v.step, minRight(plotW, v.step), maxRight(n, plotW, v.step)) }));
      if (pr) {
        // With a manual price range, dragging also moves the chart up/down.
        const shift = (dy / range.current.priceH) * (d.hi - d.lo);
        setPr({ lo: d.lo + shift, hi: d.hi + shift });
      }
      return;
    }
    const mx = px - M.left;
    const onAxis = mx > plotW;
    setAxisHover(onAxis);
    setMouse(onAxis || py > M.top + plotH ? null : { x: px, y: py });
    if (tool && pending.length) setPtr({ x: px, y: py });
    setOverDraw(!tool && !onAxis && n > 0 && hitTest(px, py) != null);
    const i = Math.floor(left + mx / view.step);
    setHover(!onAxis && i >= 0 && i < n ? i : null);
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (edit.current) { edit.current = null; return; }
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || d.axis || !n) return; // it was a drag, not a click
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    if (tool) {
      const pts = [...pending, ptFromPx(px, py)];
      if (pts.length >= NEED[tool]) {
        const id = nextId.current++;
        setDrawings((ds) => [...ds, { id, kind: tool, pts, style: { ...lastStyle } }]);
        setSel(id);
        cancelTool();
      } else {
        setPending(pts);
        setPtr({ x: px, y: py });
      }
      return;
    }
    setSel(null); // clicked empty space → deselect
    setSelInd(indicatorAt(px, py));
  };
  // Nearest visible indicator line within a few pixels of (px, py), if any.
  const indicatorAt = (px: number, py: number): string | null => {
    let best: string | null = null;
    let bestD = 7;
    const X = (i: number) => M.left + (i + 0.5 - left) * view.step;
    for (const ind of indicators) {
      if (!ind.visible) continue;
      const vals = series[ind.id];
      if (!vals) continue;
      for (let i = Math.max(0, Math.floor(left) - 1); i < Math.min(n - 1, Math.ceil(view.right)); i++) {
        if (!Number.isFinite(vals[i]) || !Number.isFinite(vals[i + 1])) continue;
        const dist = distToSeg(px, py, [X(i), pxY({ ts: 0, price: vals[i] }), X(i + 1), pxY({ ts: 0, price: vals[i + 1] })]);
        if (dist < bestD) { bestD = dist; best = `ma:${ind.id}`; }
      }
    }
    return best;
  };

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
    setIndicators((l) => [...l, { id: indId.current++, kind: item.kind, period: item.period, style, visible: true }]);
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

  // Style bar: edits the selected drawing, or the style the next drawing will get.
  const applyStyle = (st: Style) => {
    setLastStyle(st);
    if (selected && !tool) setDrawings((ds) => ds.map((d) => (d.id === selected.id ? { ...d, style: st } : d)));
  };
  const styleShown = !tool && selected ? selected.style : lastStyle;

  const atLive = Math.abs(view.right - (n + RIGHT_PAD)) < 0.5;

  // ---------- render ----------
  let body: React.ReactNode = null;
  let header: React.ReactNode = null;

  if (vis.length) {
    let lo = Infinity, hi = -Infinity, vMax = 0;
    for (const c of vis) {
      lo = Math.min(lo, type === 'line' ? c.c : c.l);
      hi = Math.max(hi, type === 'line' ? c.c : c.h);
      vMax = Math.max(vMax, c.v);
    }
    const pad = (hi - lo || 1) * 0.08;
    lo -= pad; hi += pad;
    if (pr) { lo = pr.lo; hi = pr.hi; }

    const glFrac = gainLoss ? GL_FRAC : 0;
    const macdFrac = macdData ? MACD_FRAC : 0;
    const priceH = plotH * (1 - VOL_FRAC - glFrac - macdFrac) - 8;
    range.current = { lo, hi, priceH };
    const volBase = M.top + plotH;
    const x = (i: number) => M.left + (i + 0.5 - left) * view.step;
    const y = (p: number) => M.top + ((hi - p) / (hi - lo)) * priceH;
    const yVol = (v: number) => volBase - (v / (vMax || 1)) * plotH * VOL_FRAC;
    const bodyW = Math.max(1, Math.min(14, view.step * 0.7));

    // Gain / Loss pane (between the price chart and the volume bars): same candles, same x scale.
    const glTop = M.top + priceH + 18;
    const glH = plotH * glFrac - 18;
    const glBase = candles[0].o;
    const pctOf = (c: Candle) => ((c.c - glBase) / glBase) * 100;
    let glLo = 0, glHi = 0;
    if (gainLoss) for (const c of vis) { const p = pctOf(c); glLo = Math.min(glLo, p); glHi = Math.max(glHi, p); }
    if (glHi === glLo) { glHi = 1; glLo = -1; }
    const glPad = (glHi - glLo) * 0.1;
    glLo -= glPad; glHi += glPad;
    const yGl = (p: number) => glTop + ((glHi - p) / (glHi - glLo)) * glH;
    const gl0 = yGl(0);
    const glLine = gainLoss ? vis.map((c, k) => `${k ? 'L' : 'M'}${x(i0 + k).toFixed(1)},${yGl(pctOf(c)).toFixed(1)}`).join('') : '';
    const glArea = gainLoss ? `${glLine}L${x(i0 + vis.length - 1).toFixed(1)},${gl0.toFixed(1)}L${x(i0).toFixed(1)},${gl0.toFixed(1)}Z` : '';
    const glTicks = [0, 1, 2, 3].map((t) => glLo + ((glHi - glLo) * t) / 3);
    const sgn = (v: number) => (v > 0 ? '+' : '');

    // MACD pane sits under the Gain / Loss pane (or directly under the price chart).
    const macdTop = M.top + priceH + 18 + plotH * glFrac;
    const macdH = plotH * macdFrac - 18;
    const paneEnd = M.top + plotH * (1 - VOL_FRAC); // volume bars start here
    const last = Math.min(i1, n - 1);
    let mLo = 0, mHi = 0;
    if (macdData) {
      for (let i = i0; i <= last; i++) {
        for (const v of [macdData.macd[i], macdData.signal[i], macdData.hist[i]]) {
          if (Number.isFinite(v)) { mLo = Math.min(mLo, v); mHi = Math.max(mHi, v); }
        }
      }
    }
    if (mHi === mLo) { mHi = 1; mLo = -1; }
    const mPad = (mHi - mLo) * 0.1;
    mLo -= mPad; mHi += mPad;
    const yM = (v: number) => macdTop + ((mHi - v) / (mHi - mLo)) * macdH;
    const m0 = yM(0);
    const mTicks = [0, 1, 2].map((t) => mLo + ((mHi - mLo) * t) / 2);
    const fmtM = (v: number) => `${sgn(v)}${Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)}`;
    const mPath = (arr: number[]) => {
      let d = '';
      let on = false;
      for (let i = i0; i <= last; i++) {
        const v = arr[i];
        if (!Number.isFinite(v)) { on = false; continue; }
        d += `${on ? 'L' : 'M'}${x(i).toFixed(1)},${yM(v).toFixed(1)}`;
        on = true;
      }
      return d;
    };

    const firstVis = candles[Math.max(i0, Math.ceil(left))] ?? vis[0];
    const lastVis = candles[Math.min(i1, n - 1)];
    const tone = lastVis.c >= firstVis.o ? 'up' : 'down';
    const lastAll = candles[n - 1];
    const lastTone = lastAll.c >= lastAll.o ? 'up' : 'down';

    const yTicks = Array.from({ length: 11 }, (_, i) => lo + ((hi - lo) * i) / 10);
    const everyBars = Math.max(1, Math.round(65 / view.step));
    const xTicks: number[] = [];
    for (let i = Math.ceil(i0 / everyBars) * everyBars; i <= i1; i += everyBars) {
      const px = x(i);
      if (px > M.left + 30 && px < M.left + plotW - 30) xTicks.push(i);
    }

    const hc = hover != null ? candles[hover] : null;
    const shown = hc ?? lastVis;
    const shownIdx = hover != null ? hover : Math.min(i1, n - 1);
    const prevClose = shownIdx > 0 ? candles[shownIdx - 1].c : shown.o;
    const chg = shown.c - prevClose;
    const chgPct = prevClose ? (chg / prevClose) * 100 : 0;

    // Zoomed far out: build one path per colour instead of thousands of separate shapes, so it stays fast.
    const dense = view.step < DENSE_STEP;
    const dp = { wickUp: '', wickDown: '', bodyUp: '', bodyDown: '', volUp: '', volDown: '' };
    if (dense) {
      for (let k = 0; k < vis.length; k++) {
        const c = vis[k];
        const px = x(i0 + k).toFixed(1);
        const up = c.c >= c.o;
        dp[up ? 'volUp' : 'volDown'] += `M${px},${volBase}V${yVol(c.v).toFixed(1)}`;
        if (type === 'line') continue;
        const top = y(Math.max(c.o, c.c));
        const bh = Math.max(1, Math.abs(y(c.o) - y(c.c)));
        dp[up ? 'wickUp' : 'wickDown'] += `M${px},${y(c.h).toFixed(1)}V${y(c.l).toFixed(1)}`;
        dp[up ? 'bodyUp' : 'bodyDown'] += `M${px},${top.toFixed(1)}V${(top + bh).toFixed(1)}`;
      }
    }
    const linePath = vis.map((c, k) => `${k ? 'L' : 'M'}${x(i0 + k).toFixed(1)},${y(c.c).toFixed(1)}`).join('');
    const areaPath = `${linePath}L${x(i0 + vis.length - 1).toFixed(1)},${M.top + priceH}L${x(i0).toFixed(1)},${M.top + priceH}Z`;
    const lastY = y(lastAll.c);
    const lastInRange = lastY >= M.top && lastY <= M.top + priceH;

    header = (
      <div className="tv-info">
        <div className="tv-title">
          {title && <b>{title}</b>}
          <span className="tv-big">{fmtNum(shown.c)}</span>
          <span className={`chart-chg ${chg >= 0 ? 'up' : 'down'}`}>
            {chg >= 0 ? '▲' : '▼'} {fmtNum(Math.abs(chg))} ({Math.abs(chgPct).toFixed(2)}%)
          </span>
          <span className="chart-sub">{fmtDate(shown.ts, intraday, true)}</span>
        </div>
        <div className="chart-ohlc">
          <span>O <b>{fmtNum(shown.o)}</b></span>
          <span>H <b>{fmtNum(shown.h)}</b></span>
          <span>L <b>{fmtNum(shown.l)}</b></span>
          <span>C <b>{fmtNum(shown.c)}</b></span>
          <span>Vol <b>{fmtVol(shown.v)}</b></span>
          <span>{n.toLocaleString('en-IN')} candles</span>
        </div>
        {(indicators.length > 0 || srOn || maLines) && (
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
                      onClick={() => updateInd(ind.id, { visible: !ind.visible })}>{ind.visible ? '👁' : '🚫'}</button>
                    <button type="button" title="Customize" aria-label="Customize" onClick={() => setEditId(ind.id)}>⚙</button>
                    <button type="button" title="Remove" aria-label="Remove"
                      onClick={() => setIndicators((l) => l.filter((x) => x.id !== ind.id))}>✕</button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );

    body = (
      <>
        <defs>
          <clipPath id={`${gid}-clip`}>
            <rect x={M.left} y={0} width={plotW} height={size.h} />
          </clipPath>
          <linearGradient id={`${gid}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: `var(--${tone})`, stopOpacity: 0.28 }} />
            <stop offset="100%" style={{ stopColor: `var(--${tone})`, stopOpacity: 0 }} />
          </linearGradient>
        </defs>

        {yTicks.map((t, k) => (
          <g key={t}>
            <line x1={M.left} x2={M.left + plotW} y1={y(t)} y2={y(t)} className="chart-grid" />
            {k % 2 === 0 && <text x={M.left + plotW + 8} y={y(t) + 4} className="axis">{fmtNum(t)}</text>}
          </g>
        ))}
        {xTicks.map((i, k) => (
          <g key={i}>
            <line x1={x(i)} x2={x(i)} y1={M.top} y2={volBase} className="chart-grid chart-grid-v" />
            {k % 2 === 0 && <text x={x(i)} y={size.h - 8} textAnchor="middle" className="axis">{fmtDate(candles[i].ts, intraday)}</text>}
          </g>
        ))}

        {gainLoss && glH > 24 && (
          <g pointerEvents="none">
            <defs>
              <clipPath id={`${gid}-glup`}><rect x={M.left} y={glTop} width={plotW} height={Math.max(gl0 - glTop, 0)} /></clipPath>
              <clipPath id={`${gid}-gldn`}><rect x={M.left} y={gl0} width={plotW} height={Math.max(glTop + glH - gl0, 0)} /></clipPath>
            </defs>
            <line x1={M.left} x2={M.left + plotW} y1={glTop - 9} y2={glTop - 9} className="chart-grid" />
            {glTicks.map((t) => (
              <text key={t} x={M.left + plotW + 8} y={yGl(t) + 4} className="axis">{sgn(t)}{t.toFixed(2)}%</text>
            ))}
            <path d={glArea} style={{ fill: 'var(--up)' }} opacity={0.18} clipPath={`url(#${gid}-glup)`} />
            <path d={glArea} style={{ fill: 'var(--down)' }} opacity={0.18} clipPath={`url(#${gid}-gldn)`} />
            <path d={glLine} className="line" style={{ stroke: 'var(--up)' }} clipPath={`url(#${gid}-glup)`} />
            <path d={glLine} className="line" style={{ stroke: 'var(--down)' }} clipPath={`url(#${gid}-gldn)`} />
            <line x1={M.left} x2={M.left + plotW} y1={gl0} y2={gl0} stroke="var(--ink-2)" strokeDasharray="4 3" />
            <text x={M.left + 56} y={glTop + 12} className="axis">
              Gain / Loss {sgn(pctOf(candles[shownIdx]))}{pctOf(candles[shownIdx]).toFixed(2)}%
            </text>
          </g>
        )}

        {macdData && macdH > 24 && (
          <g pointerEvents="none">
            <line x1={M.left} x2={M.left + plotW} y1={macdTop - 9} y2={macdTop - 9} className="chart-grid" />
            {mTicks.map((t) => (
              <text key={t} x={M.left + plotW + 8} y={yM(t) + 4} className="axis">{fmtM(t)}</text>
            ))}
            <g clipPath={`url(#${gid}-clip)`}>
              {vis.map((c, k) => {
                const v = macdData.hist[i0 + k];
                if (!Number.isFinite(v)) return null;
                return (
                  <rect key={`mh${c.ts}`} x={x(i0 + k) - bodyW / 2} y={Math.min(yM(v), m0)} width={bodyW}
                    height={Math.max(1, Math.abs(yM(v) - m0))} style={{ fill: v >= 0 ? 'var(--up)' : 'var(--down)' }} opacity={0.55} />
                );
              })}
              <line x1={M.left} x2={M.left + plotW} y1={m0} y2={m0} stroke="var(--ink-2)" strokeDasharray="4 3" />
              <path d={mPath(macdData.macd)} className="line" style={{ stroke: 'var(--line)' }} />
              <path d={mPath(macdData.signal)} className="line" style={{ stroke: '#f59e0b' }} />
            </g>
            <text x={M.left + 56} y={macdTop + 12} className="axis">
              MACD 12, 26, 9
              {Number.isFinite(macdData.macd[shownIdx]) && (
                <>
                  <tspan dx={8} style={{ fill: 'var(--line)' }}>{fmtM(macdData.macd[shownIdx])}</tspan>
                  {Number.isFinite(macdData.signal[shownIdx]) && (
                    <tspan dx={8} style={{ fill: '#f59e0b' }}>{fmtM(macdData.signal[shownIdx])}</tspan>
                  )}
                  {Number.isFinite(macdData.hist[shownIdx]) && (
                    <tspan dx={8} style={{ fill: macdData.hist[shownIdx] >= 0 ? 'var(--up)' : 'var(--down)' }}>
                      {fmtM(macdData.hist[shownIdx])}
                    </tspan>
                  )}
                </>
              )}
            </text>
          </g>
        )}

        <g clipPath={`url(#${gid}-clip)`}>
          {dense ? (
            <>
              <path d={dp.volUp} fill="none" className="vol" style={{ stroke: 'var(--up)', strokeWidth: Math.max(1, bodyW) }} />
              <path d={dp.volDown} fill="none" className="vol" style={{ stroke: 'var(--down)', strokeWidth: Math.max(1, bodyW) }} />
            </>
          ) : vis.map((c, k) => (
            <rect key={`v${c.ts}`} x={x(i0 + k) - Math.max(0.5, bodyW / 2)} y={yVol(c.v)} width={Math.max(1, bodyW)}
              height={volBase - yVol(c.v)} className={`vol ${c.c >= c.o ? 'vol-up' : 'vol-down'}`} />
          ))}

          {type === 'line' ? (
            <>
              <path d={areaPath} fill={`url(#${gid}-fill)`} />
              <path d={linePath} className={`line line-${tone}`} />
            </>
          ) : dense ? (
            <>
              <path d={dp.wickUp} fill="none" style={{ stroke: 'var(--up)', strokeWidth: 1 }} />
              <path d={dp.wickDown} fill="none" style={{ stroke: 'var(--down)', strokeWidth: 1 }} />
              <path d={dp.bodyUp} fill="none" style={{ stroke: 'var(--up)', strokeWidth: Math.max(1, bodyW) }} />
              <path d={dp.bodyDown} fill="none" style={{ stroke: 'var(--down)', strokeWidth: Math.max(1, bodyW) }} />
            </>
          ) : (
            vis.map((c, k) => {
              const up = c.c >= c.o;
              const i = i0 + k;
              const top = y(Math.max(c.o, c.c));
              const bh = Math.max(1, Math.abs(y(c.o) - y(c.c)));
              return (
                <g key={c.ts} className={up ? 'up-mark' : 'down-mark'}>
                  <line x1={x(i)} x2={x(i)} y1={y(c.h)} y2={y(c.l)} className="wick" />
                  <rect x={x(i) - bodyW / 2} y={top} width={bodyW} height={bh} rx={bodyW > 5 ? 1.5 : 0}
                    className={up ? 'body-up' : 'body-down'} />
                </g>
              );
            })
          )}

          {[...levels, ...latest].map((lv) => {
            const yy = y(lv.price);
            const col = lv.kind === 'support' ? 'var(--up)' : 'var(--down)';
            return (
              <g key={`sr${lv.kind}${lv.price}`} pointerEvents="none">
                <line x1={M.left} x2={M.left + plotW} y1={yy} y2={yy} stroke={col} strokeWidth={1.5} strokeDasharray="6 4" opacity={0.75} />
                <text x={M.left + 6} y={yy - 4} fill={col} fontSize={11}>
                  {lv.kind === 'support' ? 'S' : 'R'} {fmtNum(lv.price)}{lv.touches > 1 ? ` · ${lv.touches} touches` : ''}
                </text>
              </g>
            );
          })}

          {bigCandles.filter((b) => b.i >= i0 && b.i <= i1).map((b) => {
            const c = candles[b.i];
            const cx = x(b.i);
            const buy = b.dir > 0;
            const cy = buy ? y(c.l) + 6 : y(c.h) - 6;
            const pts = buy
              ? `${cx},${cy} ${cx - 6},${cy + 11} ${cx + 6},${cy + 11}`
              : `${cx},${cy} ${cx - 6},${cy - 11} ${cx + 6},${cy - 11}`;
            return (
              <g key={`bc${b.i}`}>
                <polygon points={pts} style={{ fill: buy ? bcSet.buyColor : bcSet.sellColor }}>
                  <title>{`${buy ? 'BUY' : 'SELL'} · power candle · ${fmtDate(c.ts, intraday, true)}`}</title>
                </polygon>
                {bcSet.labels && (
                  <text x={cx} y={buy ? cy + 23 : cy - 15} textAnchor="middle" fontSize={10} fontWeight={700}
                    style={{ fill: buy ? bcSet.buyColor : bcSet.sellColor }}>{buy ? 'BUY' : 'SELL'}</text>
                )}
              </g>
            );
          })}

          {openBreaks.filter((b) => b.i >= i0 && b.i <= i1).map((b) => {
            const c = candles[b.i];
            const cx = x(b.i);
            const buy = b.dir > 0;
            const cy = buy ? y(c.l) + 6 : y(c.h) - 6;
            const pts = buy
              ? `${cx},${cy} ${cx - 6},${cy + 11} ${cx + 6},${cy + 11}`
              : `${cx},${cy} ${cx - 6},${cy - 11} ${cx + 6},${cy - 11}`;
            const col = buy ? bcSet.buyColor : bcSet.sellColor;
            return (
              <g key={`ob${b.i}`}>
                <polygon points={pts} style={{ fill: col }}>
                  <title>{`${buy ? 'BUY' : 'SELL'} · open candle breakout · ${fmtDate(c.ts, intraday, true)}`}</title>
                </polygon>
                <text x={cx} y={buy ? cy + 23 : cy - 15} textAnchor="middle" fontSize={10} fontWeight={700}
                  style={{ fill: col }}>{buy ? 'ORB BUY' : 'ORB SELL'}</text>
              </g>
            );
          })}

          {indicators.filter((ind) => ind.visible).map((ind) => {
            const vals = series[ind.id];
            if (!vals) return null;
            let d = '';
            let pen = false;
            for (let i = i0; i <= i1; i++) {
              if (!Number.isFinite(vals[i])) { pen = false; continue; }
              d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(vals[i]).toFixed(1)}`;
              pen = true;
            }
            return (
              <path key={ind.id} d={d} fill="none" strokeLinejoin="round" strokeLinecap="round"
                style={{ stroke: ind.style.color, strokeWidth: ind.style.width + (`ma:${ind.id}` === selInd ? 1.5 : 0) }} />
            );
          })}
          {maLines && ([[maLines.slow, MA_SLOW], [maLines.fast, MA_FAST]] as const).map(([vals, col]) => {
            let d = '';
            let pen = false;
            for (let i = i0; i <= i1; i++) {
              if (!Number.isFinite(vals[i])) { pen = false; continue; }
              d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(vals[i]).toFixed(1)}`;
              pen = true;
            }
            return <path key={col} d={d} fill="none" strokeLinejoin="round" strokeLinecap="round" style={{ stroke: col, strokeWidth: 2 }} />;
          })}
          {maLines && maLines.marks.filter((c) => c.i >= i0 && c.i <= i1).map((c) => {
            const cx = x(c.i), cy = y(c.v);
            const up = c.dir > 0;
            const pts = up
              ? `${cx},${cy + 5} ${cx - 6},${cy + 15} ${cx + 6},${cy + 15}`
              : `${cx},${cy - 5} ${cx - 6},${cy - 15} ${cx + 6},${cy - 15}`;
            return (
              <polygon key={`ma${c.i}`} points={pts} className="cross-mark" style={{ fill: up ? 'var(--up)' : 'var(--down)' }}>
                <title>{`${maSet.kind.toUpperCase()} ${maSet.fast} crossed ${up ? 'above' : 'below'} ${maSet.kind.toUpperCase()} ${maSet.slow} · ${fmtDate(candles[c.i].ts, intraday, true)}`}</title>
              </polygon>
            );
          })}
          {crosses.filter((c) => c.i >= i0 && c.i <= i1).map((c) => {
            const cx = x(c.i), cy = y(c.v);
            const up = c.dir > 0;
            const pts = up
              ? `${cx},${cy + 5} ${cx - 6},${cy + 15} ${cx + 6},${cy + 15}`
              : `${cx},${cy - 5} ${cx - 6},${cy - 15} ${cx + 6},${cy - 15}`;
            return (
              <polygon key={`x${c.i}`} points={pts} className="cross-mark" style={{ fill: up ? 'var(--up)' : 'var(--down)' }}>
                <title>{`${c.fast.kind.toUpperCase()} ${c.fast.period} crossed ${up ? 'above' : 'below'} ${c.slow.kind.toUpperCase()} ${c.slow.period} · ${fmtDate(candles[c.i].ts, intraday, true)}`}</title>
              </polygon>
            );
          })}
        </g>

        <g clipPath={`url(#${gid}-clip)`} className="draws" pointerEvents="none">
          {drawings.map((dr) => {
            const on = dr.id === sel;
            const cls = `draw${on ? ' draw-on' : ''}`;
            const st = { stroke: dr.style.color, strokeWidth: dr.style.width + (on ? 1 : 0) };
            const P = (p: Pt) => `${pxX(p)},${pxY(p)}`;
            const dots = on && dr.kind !== 'h'
              ? dr.pts.map((p, i) => <circle key={i} cx={pxX(p)} cy={pxY(p)} r={5} className="draw-pt" style={{ stroke: dr.style.color }} />)
              : null;
            if (dr.kind === 'h') {
              const yy = pxY(dr.pts[0]);
              return <line key={dr.id} x1={M.left} x2={M.left + plotW} y1={yy} y2={yy} className={cls} style={st} />;
            }
            return (
              <g key={dr.id}>
                <polyline className={cls} style={st} points={dr.pts.map(P).join(' ')} />
                {dots}
              </g>
            );
          })}
          {tool && pending.length > 0 && (() => {
            const P = (p: Pt) => `${pxX(p)},${pxY(p)}`;
            const cur = ptr ? `${ptr.x},${ptr.y}` : null;
            const lines = [[...pending.map(P), cur ?? ''].filter(Boolean).join(' ')];
            return (
              <g>
                {lines.map((pts, i) => <polyline key={i} className="draw draw-pending" style={{ stroke: lastStyle.color, strokeWidth: lastStyle.width }} points={pts} />)}
                {pending.map((p, i) => <circle key={i} cx={pxX(p)} cy={pxY(p)} r={4} className="draw-pt" />)}
              </g>
            );
          })()}
        </g>

        {drawings.filter((dr) => dr.kind === 'h').map((dr) => (
          <g key={`t${dr.id}`} transform={`translate(${M.left + plotW + 2},${pxY(dr.pts[0]) - 9})`}>
            <rect width={M.right - 4} height={18} rx={4} className="pill pill-draw" style={{ fill: dr.style.color }} />
            <text x={(M.right - 4) / 2} y={13} textAnchor="middle" className="pill-text">{fmtNum(dr.pts[0].price)}</text>
          </g>
        ))}

        {lastInRange && (
          <>
            <line x1={M.left} x2={M.left + plotW} y1={lastY} y2={lastY} className={`last-line last-${lastTone}`} />
            <g transform={`translate(${M.left + plotW + 2},${lastY - 9})`}>
              <rect width={M.right - 4} height={18} rx={4} className={`pill pill-${lastTone}`} />
              <text x={(M.right - 4) / 2} y={13} textAnchor="middle" className="pill-text">{fmtNum(lastAll.c)}</text>
            </g>
          </>
        )}

        {mouse && (() => {
          const inMacd = !!macdData && macdH > 24 && mouse.y >= macdTop - 9 && mouse.y < paneEnd; // over the MACD pane
          const inGl = gainLoss && glH > 24 && mouse.y >= glTop - 9 && mouse.y < (macdData ? macdTop - 9 : paneEnd); // over Gain / Loss
          const mval = mHi - ((mouse.y - macdTop) / macdH) * (mHi - mLo);
          const price = hi - ((mouse.y - M.top) / priceH) * (hi - lo);
          const pct = glHi - ((mouse.y - glTop) / glH) * (glHi - glLo);
          const ts = tsOfSlot(slotOfPx(mouse.x));
          return (
            <g pointerEvents="none">
              <line x1={mouse.x} x2={mouse.x} y1={M.top} y2={volBase} className="crosshair" />
              <line x1={M.left} x2={M.left + plotW} y1={mouse.y} y2={mouse.y} className="crosshair" />
              <g transform={`translate(${M.left + plotW + 2},${mouse.y - 9})`}>
                <rect width={M.right - 4} height={18} rx={4} className="pill pill-hover" />
                <text x={(M.right - 4) / 2} y={13} textAnchor="middle" className="pill-text">{inGl ? `${sgn(pct)}${pct.toFixed(2)}%` : inMacd ? fmtM(mval) : fmtNum(price)}</text>
              </g>
              <g transform={`translate(${clamp(mouse.x - 50, 0, M.left + plotW - 100)},${size.h - 22})`}>
                <rect width={100} height={18} rx={4} className="pill pill-hover" />
                <text x={50} y={13} textAnchor="middle" className="pill-text">{fmtDate(ts, intraday, true)}</text>
              </g>
            </g>
          );
        })()}
      </>
    );
  }

  return (
    <div className="tv-chart" ref={wrap}>
      {header}
      {toolbarSlot && createPortal(
        <>
        <ChartTypeSelect value={type} onChange={setType} />
        <button type="button" className="tv-latest" onClick={() => setIndSearch(true)} disabled={!n}
          title="Add indicator">ƒx Indicators{indicators.length + (srOn ? 1 : 0) ? ` (${indicators.length + (srOn ? 1 : 0)})` : ''}</button>
        {pr && (
          <button type="button" className="tv-latest" onClick={() => setPr(null)} title="Auto-fit price scale">Auto</button>
        )}
        {!atLive && n > 0 && (
          <button type="button" className="tv-latest"
            onClick={() => setView((v) => ({ ...v, right: n + RIGHT_PAD }))}>Latest ›</button>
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
      <Movable id="draw" className="tv-draw">
        <button type="button" className={!tool ? 'on' : ''} disabled={!n} onClick={() => chooseTool(null)} title="Cursor">↖</button>
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className={tool === t.id ? 'on' : ''} disabled={!n}
            onClick={() => chooseTool(tool === t.id ? null : t.id)} title={t.tip}>{t.label}</button>
        ))}
        <button type="button" className="del" disabled={!selected} title="Delete selected line"
          onClick={() => { if (selected) { setDrawings((ds) => ds.filter((d) => d.id !== selected.id)); setSel(null); } }}>🗑</button>
      </Movable>
      {tool && <div className="tv-hint">Click to place point {pending.length + 1} of {NEED[tool]} · Esc to cancel</div>}
      {selected && !tool && <div className="tv-hint">Drag a point to reshape · drag the line to move · 🗑 or Delete to remove</div>}
      {loading && n > 0 && <div className="tv-loading">Loading older data…</div>}
      {!n && <div className="tv-empty">{loading ? 'Loading…' : 'Enter a token and scrip code, then press Fetch.'}</div>}
      <svg
        ref={svgRef}
        width={size.w}
        height={size.h}
        role="img"
        aria-label={`${type === 'line' ? 'Price line' : 'Candlestick'} chart`}
        className="tv-svg"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => { if (!drag.current && !edit.current) { setHover(null); setAxisHover(false); setMouse(null); } }}
        style={axisHover ? { cursor: 'ns-resize' } : overDraw ? { cursor: 'move' } : undefined}
        onDoubleClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (e.clientX - rect.left - M.left > plotW) setPr(null); // double-click axis → auto-fit
          else setView((v) => ({ ...v, right: n + RIGHT_PAD }));
        }}
      >
        {body}
      </svg>
    </div>
  );
}
