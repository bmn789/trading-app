export type Macd = { macd: number[]; signal: number[]; hist: number[] };

/** Exponential moving average, seeded with the simple average of the first `period` valid values. NaN until then. */
function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  const k = 2 / (period + 1);
  let prev: number | null = null;
  let count = 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (prev === null) {
      sum += v;
      if (++count === period) {
        prev = sum / period;
        out[i] = prev;
      }
    } else {
      prev = v * k + prev * (1 - k);
      out[i] = prev;
    }
  }
  return out;
}

/**
 * MACD: fast EMA minus slow EMA of the close, a signal line (EMA of the MACD line) and the histogram
 * (MACD minus signal). Defaults are the classic 12 / 26 / 9. Entries are NaN while there isn't enough data.
 */
export function calcMacd(closes: number[], fast = 12, slow = 26, signalPeriod = 9): Macd {
  const f = ema(closes, fast);
  const s = ema(closes, slow);
  const macd = closes.map((_, i) => (Number.isFinite(f[i]) && Number.isFinite(s[i]) ? f[i] - s[i] : NaN));
  const signal = ema(macd, signalPeriod);
  const hist = macd.map((m, i) => (Number.isFinite(m) && Number.isFinite(signal[i]) ? m - signal[i] : NaN));
  return { macd, signal, hist };
}
