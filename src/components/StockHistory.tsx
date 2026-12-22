import { useEffect, useRef, useState } from 'react';
import { IndStockApi, type Candle } from '../lib/indStockApi';
import { applyTick, type Tick } from '../lib/liveCandle';
import { useLiveTicks } from '../lib/useLiveTicks';
import StockChart from './StockChart';
import StockSearch, { loadStocks, type Stock } from './StockSearch';
import RightMenu from './RightMenu';
import { INTERVALS, loadChartState, saveChartState } from '../lib/chartStore';
import { useChartReady } from '../lib/useChartReady';
import { intervalLabel } from '../lib/chartValidate';

const DAY = 86400000;
// Max window per request, per the API docs.
const windowDays = (iv: string) => {
  const m = /^(\d+)minute$/.exec(iv);
  return m ? (parseInt(m[1], 10) >= 60 ? 15 : 7) : 365;
};
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const api = IndStockApi.proxy(); // token (INDTOKEN) lives on the server

// ?scrip=NSE_2885 (also ?code=): a scrip code such as NSE_2885, BSE_500325 or NFO_51011. Anything else is ignored.
function scripFromUrl(): string | null {
  const p = new URLSearchParams(location.search);
  const v = (p.get('scrip') ?? p.get('code') ?? '').trim().toUpperCase();
  return /^[A-Z]+_\d+$/.test(v) ? v : null;
}
/** Keeps the address bar on the stock being charted so the link can be shared / bookmarked. */
function syncUrl(code: string) {
  const u = new URL(location.href);
  u.searchParams.delete('code');
  u.searchParams.set('scrip', code);
  history.replaceState(null, '', u);
}

// What the loaded candles were fetched with. "Load older" reuses this, not the toolbar,
// so changing the toolbar can never mix different stocks/intervals in one chart.
type Loaded = { stock: Stock; interval: string };

// No date pickers: always start from now and page backwards. Paging stops when a window returns no
// older candles, or at this hard floor.
const FLOOR = new Date('1990-01-01').getTime();

/** Waits for the saved chart setup to load from the server before rendering the chart page. */
export default function StockHistory() {
  const ready = useChartReady();
  return ready ? <StockHistoryInner /> : <main className="dash"><p className="dash-empty p-5">Loading…</p></main>;
}

function StockHistoryInner() {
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
  // Gain / Loss pane inside the chart.
  const [glOn, setGlOn] = useState(saved.glOn);
  const onGainLoss = (on: boolean) => {
    setGlOn(on);
    saveChartState({ glOn: on });
  };
  const [macdOn, setMacdOn] = useState(saved.macdOn);
  const onMacd = (on: boolean) => {
    setMacdOn(on);
    saveChartState({ macdOn: on });
  };
  const [lsrOn, setLsrOn] = useState(saved.lsrOn);
  const onLevels = (on: boolean) => {
    setLsrOn(on);
    saveChartState({ lsrOn: on });
  };
  const [signalsActive, setSignalsActive] = useState(false);
  const [signalsSlot, setSignalsSlot] = useState<HTMLElement | null>(null); // right-menu Signals panel
  const [autoActive, setAutoActive] = useState(false);
  const [autoSlot, setAutoSlot] = useState<HTMLElement | null>(null); // right-menu Auto trade panel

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

  // Opening the page: /symbol?scrip=NSE_2885 (stock) or ?scrip=NFO_51011 (F&O) wins over the saved stock;
  // otherwise reload the saved stock with the saved timeframe.
  useEffect(() => {
    const code = scripFromUrl();
    if (!code) {
      if (saved.stock) start(saved.stock, saved.interval);
      return;
    }
    let off = false;
    loadStocks().then((all) => {
      if (off) return;
      const hit = all.find((s) => s.code.toUpperCase() === code);
      const s: Stock = hit ?? { code, name: code }; // not in the CSV: still chart it, labelled by its code
      setStock(s);
      saveChartState({ stock: s });
      start(s, saved.interval);
    });
    return () => { off = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onSelect = (s: Stock) => {
    setStock(s);
    setSearchOpen(false);
    saveChartState({ stock: s });
    syncUrl(s.code);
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

  // Live ticks from the provider WebSocket (via /api/stocks/live), folded into the last candle.
  // Buffered and flushed ~4x/second so a busy stock doesn't re-render the chart on every tick.
  const pending = useRef<Tick[]>([]);
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;
  const { live } = useLiveTicks(loaded?.stock.code ?? null, (t) => pending.current.push(t));
  useEffect(() => {
    pending.current = [];
    const id = window.setInterval(() => {
      const ticks = pending.current;
      const q = loadedRef.current;
      if (!ticks.length || !q) return;
      pending.current = [];
      setCandles((prev) => ticks.reduce((cs, t) => applyTick(cs, t, q.interval), prev));
    }, 250);
    return () => window.clearInterval(id);
  }, [loaded]);

  const canLoadOlder =!!loaded && windowStart != null && windowStart > FLOOR && !exhausted;
  // Called by the chart when the user scrolls to the left edge of the loaded data.
  const latest = useRef({ loaded, windowStart, candles });
  latest.current = { loaded, windowStart, candles };
  const onNeedOlder = () => {
    const { loaded: q, windowStart: ws, candles: cs } = latest.current;
    if (q && ws != null) run(q, ws, cs);
  };

  return (
    <div className="tv">
      <div className="tv-row">
      <div className="tv-main">
      <div className="tv-bar">
        <button type="button" className="search-btn" onClick={() => setSearchOpen(true)}>
          <span aria-hidden>🔍</span> {stock ? stock.name : 'Search stock'}
          {stock && <small>{stock.code}</small>}
          <kbd>Ctrl K</kbd>
        </button>
        <select value={interval} onChange={(e) => onInterval(e.target.value)} aria-label="Interval">
          {INTERVALS.map((i) => <option key={i} value={i}>{intervalLabel(i)}</option>)}
        </select>
        {live && <span className="live-badge" title="Receiving live prices">● LIVE</span>}
        <div ref={setSlot} className="flex items-center gap-2" />
        {message && <span className={`bar-msg ${message.type === 'err' ? 'msg-err' : 'msg-ok'}`}>{message.text}</span>}
      </div>

      <StockChart
        candles={candles}
        intraday={/minute$/.test(loaded?.interval ?? interval)}
        loading={loading}
        canLoadOlder={canLoadOlder}
        onNeedOlder={onNeedOlder}
        title={loaded ? `${loaded.stock.name} · ${intervalLabel(loaded.interval)}` : undefined}
        drawKey={loaded?.stock.code}
        stock={loaded?.stock ?? null}
        interval={loaded?.interval}
        toolbarSlot={slot}
        signalsSlot={signalsSlot}
        onSignalsActive={setSignalsActive}
        autoSlot={autoSlot}
        onAutoActive={setAutoActive}
        gainLoss={glOn}
        macd={macdOn}
        latestLevels={lsrOn}
      />
      </div>
      <RightMenu gainLoss={glOn} onGainLoss={onGainLoss} macd={macdOn} onMacd={onMacd} levels={lsrOn} onLevels={onLevels} onSignalsSlot={setSignalsSlot} signalsActive={signalsActive}
        onAutoSlot={setAutoSlot} autoActive={autoActive}
        stock={loaded?.stock ?? null} price={candles.length ? candles[candles.length - 1].c : null} />
      </div>

      <StockSearch open={searchOpen} onClose={() => setSearchOpen(false)} onSelect={onSelect} />
    </div>
  );
}
