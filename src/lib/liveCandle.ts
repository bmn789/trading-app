import type { Candle } from './indStockApi';

export type Tick = { ts: number; ltp: number };

const IST = 330 * 60000; // India has no DST

/** Milliseconds covered by one candle of `interval`, or null for week/month (bucket taken from the last candle). */
export function intervalMs(interval: string): number | null {
  const m = /^(\d+)minute$/.exec(interval);
  if (m) return parseInt(m[1], 10) * 60000;
  if (interval === '1day') return 86400000;
  return null;
}

function bucketOf(ts: number, interval: string): number {
  const ms = intervalMs(interval);
  if (ms === null) return -1;
  if (ms === 86400000) return Math.floor((ts + IST) / ms) * ms - IST; // IST midnight
  // Intraday: NSE sessions open at 09:15 IST, so align buckets to that (matters for 30/60/120/... minute candles).
  const open = 9 * 3600000 + 15 * 60000;
  const day = Math.floor((ts + IST) / 86400000) * 86400000 - IST;
  return day + open + Math.floor((ts - day - open) / ms) * ms;
}

/** Fold one live tick into the candle list. Returns the same array when nothing changes. */
export function applyTick(candles: Candle[], tick: Tick, interval: string): Candle[] {
  const last = candles[candles.length - 1];
  if (!last || !(tick.ltp > 0)) return candles;
  let bucket = bucketOf(tick.ts, interval);
  if (bucket === -1) {
    // week / month: only ever update the current candle
    bucket = last.ts;
  }
  if (bucket < last.ts) return candles; // stale tick
  if (bucket === last.ts) {
    const c = { ...last, c: tick.ltp, h: Math.max(last.h, tick.ltp), l: Math.min(last.l, tick.ltp) };
    return [...candles.slice(0, -1), c];
  }
  return [...candles, { ts: bucket, o: tick.ltp, h: tick.ltp, l: tick.ltp, c: tick.ltp, v: 0 }];
}
