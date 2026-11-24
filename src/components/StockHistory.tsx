import { useEffect, useRef, useState } from 'react';
import { IndStockApi, type Candle } from '../lib/indStockApi';
import StockChart from './StockChart';
import StockSearch, { type Stock } from './StockSearch';
import { INTERVALS, loadChartState, saveChartState } from '../lib/chartStore';

const DAY = 86400000;
// Max window per request, per the API docs.
const windowDays = (iv: string) => {
  const m = /^(\d+)minute$/.exec(iv);
  return m ? (parseInt(m[1], 10) >= 60 ? 15 : 7) : 365;
};
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const api = IndStockApi.proxy(); // token (INDTOKEN) lives on the server

// What the loaded candles were fetched with. "Load older" reuses this, not the toolbar,
// so changing the toolbar can never mix different stocks/intervals in one chart.
type Loaded = { stock: Stock; interval: string };

// No date pickers: always start from now and page backwards. Paging stops when a window returns no
// older candles, or at this hard floor.
const FLOOR = new Date('1990-01-01').getTime();

export default function StockHistory() {
  const [saved] = useState(loadChartState); // last session's stock + timeframe
  const [stock, setStock] = useState<Stock | null>(saved.stock);
  const [interval, setInterval] = useState(saved.interval);
  const [searchOpen, setSearchOpen] = useState(false);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [windowStart, setWindowStart] = useState<number | null>(null); // oldest ms requested so far
  const [exhausted, setExhausted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const busy = useRef(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null); // header spot where the chart puts its controls

  // One request per call: either the first window, or the window just before the oldest one.
  const run = async (q: Loaded, end: number, existing: Candle[]) => {
    if (busy.current) return;
    busy.current = true;
    const start = Math.max(end - windowDays(q.interval) * DAY, FLOOR);
    setLoading(true);
    setMessage(null);
    try {
      const batch = await api.getCandles({ scrip: q.stock.code, interval: q.interval, start, end });
      const byTs = new Map<number, Candle>();
      for (const c of [...batch, ...existing]) byTs.set(c.ts, c); // de-duplicate by timestamp
      const merged = [...byTs.values()].sort((a, b) => a.ts - b.ts);
      setCandles(merged);
      setLoaded(q);
      setWindowStart(start);
      setExhausted(existing.length > 0 && merged.length === existing.length);
      setMessage({ type: 'ok', text: `${merged.length.toLocaleString('en-IN')} candles · back to ${isoDay(start)}` });
    } catch (err) {
      setMessage({ type: 'err', text: (err as Error).message });
    } finally {
      setLoading(false);
      busy.current = false;
    }
  };

  const start = (s: Stock, iv: string) => {
    setCandles([]);
    setLoaded(null);
    setWindowStart(null);
    setExhausted(false);
    run({ stock: s, interval: iv }, Date.now() + DAY, []); // end_time is exclusive
  };

  // Coming back to the page: reload the saved stock with the saved timeframe.
  useEffect(() => {
    if (saved.stock) start(saved.stock, saved.interval);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onSelect = (s: Stock) => {
    setStock(s);
    setSearchOpen(false);
    saveChartState({ stock: s });
    start(s, interval);
  };

  const onInterval = (iv: string) => {
    setInterval(iv);
    saveChartState({ interval: iv });
    if (stock) start(stock, iv);
  };

  // Ctrl/Cmd+K or "/" opens the search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /input|textarea|select/i.test((e.target as HTMLElement)?.tagName ?? '');
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const canLoadOlder = !!loaded && windowStart != null && windowStart > FLOOR && !exhausted;
  // Called by the chart when the user scrolls to the left edge of the loaded data.
  const latest = useRef({ loaded, windowStart, candles });
  latest.current = { loaded, windowStart, candles };
  const onNeedOlder = () => {
    const { loaded: q, windowStart: ws, candles: cs } = latest.current;
    if (q && ws != null) run(q, ws, cs);
  };

  return (
    <div className="tv">
      <div className="tv-bar">
        <button type="button" className="search-btn" onClick={() => setSearchOpen(true)}>
          <span aria-hidden>🔍</span> {stock ? stock.name : 'Search stock'}
          {stock && <small>{stock.code}</small>}
          <kbd>Ctrl K</kbd>
        </button>
        <select value={interval} onChange={(e) => onInterval(e.target.value)} aria-label="Interval">
          {INTERVALS.map((i) => <option key={i}>{i}</option>)}
        </select>
        <div ref={setSlot} className="flex items-center gap-2" />
        {message && <span className={`bar-msg ${message.type === 'err' ? 'msg-err' : 'msg-ok'}`}>{message.text}</span>}
      </div>

      <StockChart
        candles={candles}
        intraday={/minute$/.test(loaded?.interval ?? interval)}
        loading={loading}
        canLoadOlder={canLoadOlder}
        onNeedOlder={onNeedOlder}
        title={loaded ? `${loaded.stock.name} · ${loaded.interval}` : undefined}
        drawKey={loaded?.stock.code}
        toolbarSlot={slot}
      />

      <StockSearch open={searchOpen} onClose={() => setSearchOpen(false)} onSelect={onSelect} />
    </div>
  );
}
