import { useEffect, useMemo, useState } from 'react';
import { IndStockApi } from './indStockApi';

const api = IndStockApi.proxy();
const DAY = 86400000;
const REFRESH_MS = 15000;
const MAX_STREAMS = 5; // browsers allow ~6 concurrent HTTP/1.1 connections per host; scrips beyond this rely on polling
const IST = 5.5 * 3600000;
export const istDay = (ts: number) => Math.floor(((ts < 1e12 ? ts * 1000 : ts) + IST) / DAY);

/**
 * Latest traded price per scrip (close of the newest 1-minute candle in the last 5 days) and the previous
 * trading day's close, for the 1-day change.
 */
export function useLastPrices(codes: string[]) {
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [prevs, setPrevs] = useState<Record<string, number>>({});
  const [dayCloses, setDayCloses] = useState<Record<string, Record<number, number>>>({});
  const [error, setError] = useState('');
  const key = codes.join(',');

  useEffect(() => {
    if (!codes.length) return;
    let dead = false;
    const load = async () => {
      const now = Date.now();
      const out: Record<string, number> = {};
      const prev: Record<string, number> = {};
      const closes: Record<string, Record<number, number>> = {};
      let failed = '';
      await Promise.all(codes.map(async (scrip) => {
        try {
          const cs = await api.getCandles({ scrip, interval: '1minute', start: now - 5 * DAY, end: now + DAY });
          if (cs.length) {
            const last = cs[cs.length - 1];
            out[scrip] = last.c;
            const byDay: Record<number, number> = {};
            for (const c of cs) byDay[istDay(c.ts)] = c.c; // ascending, so the last write is the day's close
            closes[scrip] = byDay;
            const d = istDay(last.ts);
            for (let i = cs.length - 2; i >= 0; i--) {
              if (istDay(cs[i].ts) < d) { prev[scrip] = cs[i].c; break; }
            }
          }
        } catch (e) { failed = (e as Error).message; }
      }));
      if (dead) return;
      setPrices((p) => ({ ...p, ...out }));
      setPrevs((p) => ({ ...p, ...prev }));
      setDayCloses((p) => ({ ...p, ...closes }));
      setError(failed);
    };
    load();
    const id = window.setInterval(() => !document.hidden && load(), REFRESH_MS);
    return () => { dead = true; window.clearInterval(id); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time LTP from the provider WebSocket (one SSE stream per scrip via /api/stocks/live). The candle
  // polling above stays as the baseline/fallback; a live tick overrides it as soon as one arrives.
  const [live, setLive] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!codes.length) return;
    const streams = new Map<string, EventSource>();
    const open = () => {
      if (document.hidden) return;
      for (const scrip of codes.slice(0, MAX_STREAMS)) {
        if (streams.has(scrip)) continue;
        const es = new EventSource(`/api/stocks/live?scrip-codes=${encodeURIComponent(scrip)}`);
        es.onmessage = (e) => {
          try {
            const ltp = JSON.parse(e.data)?.ltp;
            if (typeof ltp === 'number' && ltp > 0) setLive((p) => (p[scrip] === ltp ? p : { ...p, [scrip]: ltp }));
          } catch { /* ignore malformed frame */ }
        };
        streams.set(scrip, es); // EventSource reconnects by itself on errors
      }
    };
    const close = () => { streams.forEach((es) => es.close()); streams.clear(); };
    const onVis = () => (document.hidden ? close() : open());
    open();
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); close(); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const merged = useMemo(() => ({ ...prices, ...live }), [prices, live]);
  return { prices: merged, prevs, dayCloses, error };
}
