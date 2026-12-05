import { useEffect, useMemo, useRef, useState } from 'react';
import { IndStockApi, type Candle } from '../lib/indStockApi';
import { initChartState } from '../lib/chartStore';
import type { Stock } from './StockSearch';

const DAY = 86400000;
const WINDOW = 365; // days per request (API max for daily candles)
const api = IndStockApi.proxy();

const ms = (ts: number) => (ts < 1e12 ? ts * 1000 : ts);
const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
const fmtTick = (t: number) => new Date(t).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

type Pt = { t: number; pct: number; close: number };

/** Day-over-day % change of the close (the first candle uses its own open). */
function toPoints(candles: Candle[]): Pt[] {
  return candles.map((c, i) => {
    const base = i > 0 ? candles[i - 1].c : c.o;
    return { t: ms(c.ts), pct: base ? ((c.c - base) / base) * 100 : 0, close: c.c };
  });
}

/** Round-number ticks covering [lo, hi]. */
function niceTicks(lo: number, hi: number, n = 6) {
  const span = hi - lo || 1;
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.floor(lo / step) * step;
  const out: number[] = [];
  for (let v = start; v <= hi + step * 0.5; v += step) out.push(+v.toFixed(10));
  return out;
}

function Dots({ pts, width, height }: { pts: Pt[]; width: number; height: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const m = { l: 52, r: 12, t: 12, b: 28 };
  const w = Math.max(width - m.l - m.r, 10);
  const h = Math.max(height - m.t - m.b, 10);

  // Auto y range; always includes 0 so the stems reach it.
  const { ticks, lo, hi } = useMemo(() => {
    const vals = pts.map((p) => p.pct);
    const min = Math.min(0, ...vals);
    const max = Math.max(0, ...vals);
    const pad = (max - min || 1) * 0.05;
    const tk = niceTicks(min - (min < 0 ? pad : 0), max + (max > 0 ? pad : 0));
    return { ticks: tk, lo: tk[0], hi: tk[tk.length - 1] };
  }, [pts]);

  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t;
  const x = (t: number) => m.l + (t1 === t0 ? w / 2 : ((t - t0) / (t1 - t0)) * w);
  const y = (v: number) => m.t + h - ((v - lo) / (hi - lo || 1)) * h;
  const y0 = y(0);

  const xTicks = useMemo(() => {
    const n = Math.max(2, Math.floor(w / 90));
    return Array.from({ length: n }, (_, i) => t0 + ((t1 - t0) * i) / (n - 1));
  }, [t0, t1, w]);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    let best = 0;
    let bd = Infinity;
    pts.forEach((p, i) => {
      const d = Math.abs(x(p.t) - px);
      if (d < bd) { bd = d; best = i; }
    });
    setHover(best);
  };

  const hp = hover != null ? pts[hover] : null;
  const dotR = pts.length > 200 ? 2 : 3;

  return (
    <svg width={width} height={height} className="hist-svg" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={m.l} x2={m.l + w} y1={y(v)} y2={y(v)} className="chart-grid" />
          <text x={m.l - 6} y={y(v) + 4} textAnchor="end" className="axis">{v.toFixed(Math.abs(ticks[1] - ticks[0]) < 1 ? 1 : 0)}%</text>
        </g>
      ))}
      {xTicks.map((t, i) => (
        <text key={i} x={x(t)} y={height - 8} textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'} className="axis">{fmtTick(t)}</text>
      ))}
      <line x1={m.l} x2={m.l + w} y1={y0} y2={y0} className="hist-zero" />
      {pts.map((p) => (
        <line key={p.t} x1={x(p.t)} x2={x(p.t)} y1={y0} y2={y(p.pct)} className={p.pct >= 0 ? 'hist-stem-up' : 'hist-stem-down'} />
      ))}
      {pts.map((p) => (
        <circle key={p.t} cx={x(p.t)} cy={y(p.pct)} r={dotR} className={p.pct >= 0 ? 'dot-up' : 'dot-down'} />
      ))}
      {hp && (
        <>
          <line x1={x(hp.t)} x2={x(hp.t)} y1={m.t} y2={m.t + h} className="crosshair" />
          <circle cx={x(hp.t)} cy={y(hp.pct)} r={dotR + 3} className={`${hp.pct >= 0 ? 'dot-up' : 'dot-down'} dot`} />
        </>
      )}
    </svg>
  );
}

export default function HistoricalData() {
  const [stock, setStock] = useState<Stock | null>(null);
  const [ready, setReady] = useState(false);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [windowStart, setWindowStart] = useState<number | null>(null);
  const [exhausted, setExhausted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  const load = async (s: Stock, end: number, existing: Candle[]) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(null);
    const start = end - WINDOW * DAY;
    try {
      const batch = await api.getCandles({ scrip: s.code, interval: '1day', start, end });
      const byTs = new Map<number, Candle>();
      for (const c of [...batch, ...existing]) byTs.set(c.ts, c);
      const merged = [...byTs.values()].sort((a, b) => a.ts - b.ts);
      setExhausted(existing.length > 0 && merged.length === existing.length);
      setCandles(merged);
      setWindowStart(start);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
      busy.current = false;
    }
  };

  // The active stock is whatever the chart page last had open.
  useEffect(() => {
    let live = true;
    initChartState().then((saved) => {
      if (!live) return;
      const s = saved.stock;
      setStock(s);
      setReady(true);
      if (s) load(s, Date.now() + DAY, []);
    });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready]);

  const pts = useMemo(() => toPoints(candles), [candles]);
  const up = pts.filter((p) => p.pct > 0).length;
  const down = pts.filter((p) => p.pct < 0).length;
  const avg = pts.length ? pts.reduce((a, p) => a + p.pct, 0) / pts.length : 0;
  const best = pts.length ? pts.reduce((a, p) => (p.pct > a.pct ? p : a)) : null;
  const worst = pts.length ? pts.reduce((a, p) => (p.pct < a.pct ? p : a)) : null;

  return (
    <main className="hist">
      <header className="hist-head">
        <div>
          <h1>{stock ? stock.name : 'Historical data'}</h1>
          <p>Daily % change{stock ? ` · ${stock.code}` : ''}{pts.length ? ` · ${fmtDate(pts[0].t)} – ${fmtDate(pts[pts.length - 1].t)} · ${pts.length} days` : ''}</p>
        </div>
        {stock && windowStart != null && !exhausted && (
          <button type="button" disabled={loading} onClick={() => load(stock, windowStart, candles)}>
            {loading ? 'Loading…' : 'Load older'}
          </button>
        )}
      </header>

      {ready && !stock && <p className="dash-empty">No active stock. Open the <a href="/stocks">chart</a> and pick one first.</p>}
      {error && <div className="msg-err px-2 py-1 text-xs">{error}</div>}

      {pts.length > 0 && (
        <div className="hist-stats">
          <div><span>Up days</span><b className="up">{up}</b></div>
          <div><span>Down days</span><b className="down">{down}</b></div>
          <div><span>Average</span><b className={avg >= 0 ? 'up' : 'down'}>{avg.toFixed(2)}%</b></div>
          {best && <div><span>Best</span><b className="up">+{best.pct.toFixed(2)}% <small>{fmtDate(best.t)}</small></b></div>}
          {worst && <div><span>Worst</span><b className="down">{worst.pct.toFixed(2)}% <small>{fmtDate(worst.t)}</small></b></div>}
        </div>
      )}

      <div ref={box} className="hist-chart">
        {pts.length > 0 && size.w > 0 && <Dots pts={pts} width={size.w} height={size.h} />}
        {loading && pts.length === 0 && <div className="tv-empty">Loading…</div>}
      </div>
    </main>
  );
}
