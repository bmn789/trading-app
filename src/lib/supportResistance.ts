export type Bar = { ts: number; o: number; h: number; l: number; c: number; v: number };

export type Level = {
  price: number;
  touches: number; // swing points that fall inside this level's zone
  lastTs: number; // most recent touch
  kind: 'support' | 'resistance'; // relative to the latest close
};

type Options = {
  swing?: number; // bars on each side a high/low must beat to count as a swing point
  lookback?: number; // only the most recent N bars are used
  perSide?: number; // max levels returned above and below the price
  minTouches?: number;
};

/** Average true range of the last `period` bars. */
function atr(bars: Bar[], period = 14): number {
  const from = Math.max(1, bars.length - period);
  let sum = 0;
  let cnt = 0;
  for (let i = from; i < bars.length; i++) {
    const b = bars[i];
    const pc = bars[i - 1].c;
    sum += Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc));
    cnt++;
  }
  return cnt ? sum / cnt : 0;
}

/**
 * Automatic support / resistance:
 *  1. find swing highs / lows (fractals),
 *  2. merge swing prices that sit within ~0.6 ATR of each other into one zone,
 *  3. rank zones by touches (recent ones weigh more) and keep the strongest on each side of the price.
 */
export function findLevels(all: Bar[], opt: Options = {}): Level[] {
  const { swing = 5, lookback = 400, perSide = 3, minTouches = 2 } = opt;
  const bars = all.slice(-lookback);
  if (bars.length < swing * 2 + 2) return [];

  const last = bars[bars.length - 1].c;
  const tol = Math.max(atr(bars) * 0.6, last * 0.002);

  const pts: { price: number; ts: number; idx: number }[] = [];
  for (let i = swing; i < bars.length - swing; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - swing; j <= i + swing; j++) {
      if (j === i) continue;
      if (bars[j].h >= bars[i].h) isHigh = false;
      if (bars[j].l <= bars[i].l) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) pts.push({ price: bars[i].h, ts: bars[i].ts, idx: i });
    if (isLow) pts.push({ price: bars[i].l, ts: bars[i].ts, idx: i });
  }
  pts.sort((a, b) => a.price - b.price);

  // Greedy 1-D clustering on price.
  const zones: { sum: number; n: number; lastTs: number; score: number }[] = [];
  let cur: (typeof zones)[number] | null = null;
  for (const p of pts) {
    if (cur && p.price - cur.sum / cur.n <= tol) {
      cur.sum += p.price;
      cur.n++;
      cur.lastTs = Math.max(cur.lastTs, p.ts);
      cur.score += 0.5 + p.idx / bars.length; // newer swings count up to 1.5x
    } else {
      cur = { sum: p.price, n: 1, lastTs: p.ts, score: 0.5 + p.idx / bars.length };
      zones.push(cur);
    }
  }

  const levels = zones
    .filter((z) => z.n >= minTouches)
    .map((z) => ({ price: z.sum / z.n, touches: z.n, lastTs: z.lastTs, score: z.score }));

  const top = (side: typeof levels) => side.sort((a, b) => b.score - a.score).slice(0, perSide);
  const above = top(levels.filter((l) => l.price > last));
  const below = top(levels.filter((l) => l.price <= last));

  return [
    ...above.map((l): Level => ({ price: l.price, touches: l.touches, lastTs: l.lastTs, kind: 'resistance' })),
    ...below.map((l): Level => ({ price: l.price, touches: l.touches, lastTs: l.lastTs, kind: 'support' })),
  ];
}

/**
 * The current channel: the strongest resistance and strongest support (most swing touches, recent ones
 * weigh more) over the recent bars - the boundaries price keeps respecting, not just whatever is nearest.
 * Result is at most two lines: 1 resistance + 1 support, or - when every strong level sits on one side of
 * the price (e.g. after a breakout) - the two strongest on that side.
 */
export function findLatestLevels(all: Bar[], lookback = 250): Level[] {
  for (const minTouches of [3, 2, 1]) {
    const found = findLevels(all, { lookback, perSide: 2, minTouches });
    const res = found.filter((l) => l.kind === 'resistance'); // already ranked strongest first
    const sup = found.filter((l) => l.kind === 'support');
    if (res.length && sup.length) return [res[0], sup[0]];
    if (res.length + sup.length >= 2) return (res.length ? res : sup).slice(0, 2);
  }
  return [];
}
