/** "Candle Marks": a mark on every Nth candle, counted backwards from the newest one (20 = newest, 20 back, 40 back ...). */
export type MarkSettings = {
  candles: number; // a mark on every this-many-th candle
};

export const MARK_LIMITS = [1, 1000] as const;
export const MARK_DEFAULTS: MarkSettings = { candles: 20 };

/**
 * Indexes (ascending) of the candles that carry a mark. The newest candle is the last candle of the newest group of
 * `every` candles, so it is marked, then every `every` candles before it. When a new candle arrives the marks move with it.
 */
export function findCandleMarks(n: number, every: number): number[] {
  const out: number[] = [];
  if (!(every >= 1)) return out;
  for (let i = n - 1; i >= 0; i -= every) out.push(i);
  return out.reverse();
}
