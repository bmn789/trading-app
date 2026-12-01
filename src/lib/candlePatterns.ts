export type Bar = { ts: number; o: number; h: number; l: number; c: number; v: number };

export type PowerCandle = { i: number; dir: 1 | -1 }; // 1 = bullish (buy), -1 = bearish (sell)

/** User-adjustable settings of the "Power Candles" indicator. */
export type PowerSettings = {
  bodyMult: number; // body must be >= this many times the average body
  maxTail: number; // each tail (wick) may be at most this % of the candle's high-low range (100 = tails ignored)
  avgBars: number; // candles used for the "average body" yardstick
  showBuy: boolean;
  showSell: boolean;
  labels: boolean; // write BUY / SELL under / over the arrow
  buyColor: string;
  sellColor: string;
};

export const POWER_DEFAULTS: PowerSettings = {
  bodyMult: 1.5,
  maxTail: 100,
  avgBars: 20,
  showBuy: true,
  showSell: true,
  labels: true,
  buyColor: '#16a34a',
  sellColor: '#dc2626',
};

/**
 * Open candle breakout: the first candle of each trading day (IST) sets a range. The first later candle
 * that closes above its high is a buy, below its low a sell (one signal per day). Intraday charts only.
 */
export function findOpenBreakouts(bars: Bar[]): PowerCandle[] {
  const out: PowerCandle[] = [];
  const dayOf = (ts: number) => Math.floor((ts + 19800) / 86400); // IST day number
  let day = NaN;
  let first = -1;
  let done = false;
  for (let i = 0; i < bars.length; i++) {
    const d = dayOf(bars[i].ts);
    if (d !== day) { day = d; first = i; done = false; continue; }
    if (done) continue;
    const f = bars[first];
    if (bars[i].c > f.h) { out.push({ i, dir: 1 }); done = true; }
    else if (bars[i].c < f.l) { out.push({ i, dir: -1 }); done = true; }
  }
  return out;
}

/**
 * Power Candles: big, long-bodied candles with tiny tails (marubozu-style).
 * Bullish ones are buy signals, bearish ones are sell signals.
 */
export function findPowerCandles(bars: Bar[], s: PowerSettings = POWER_DEFAULTS): PowerCandle[] {
  const out: PowerCandle[] = [];
  const avgBars = Math.max(1, Math.floor(s.avgBars));
  const maxWick = s.maxTail / 100;
  const body = (b: Bar) => Math.abs(b.c - b.o);
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (i >= avgBars) {
      const avg = sum / avgBars;
      const range = b.h - b.l;
      const bd = body(b);
      if (range > 0 && avg > 0 && bd >= avg * s.bodyMult) {
        const upper = b.h - Math.max(b.o, b.c);
        const lower = Math.min(b.o, b.c) - b.l;
        if (upper <= range * maxWick && lower <= range * maxWick && b.c !== b.o) {
          const dir = b.c > b.o ? 1 : -1;
          if (dir > 0 ? s.showBuy : s.showSell) out.push({ i, dir });
        }
      }
      sum -= body(bars[i - avgBars]);
    }
    sum += body(b);
  }
  return out;
}
