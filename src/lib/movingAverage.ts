type Closed = { ts: number; c: number };

/** Moving average of the close, aligned with `candles` (NaN while there isn't enough history yet). */
export function calcMA(kind: 'sma' | 'ema', period: number, candles: { c: number }[]): number[] {
  const out = new Array<number>(candles.length).fill(NaN);
  const p = Math.max(1, Math.floor(period));
  if (candles.length < p) return out;
  if (kind === 'sma') {
    let sum = 0;
    for (let i = 0; i < candles.length; i++) {
      sum += candles[i].c;
      if (i >= p) sum -= candles[i - p].c;
      if (i >= p - 1) out[i] = sum / p;
    }
  } else {
    const k = 2 / (p + 1);
    let e = 0;
    for (let i = 0; i < candles.length; i++) {
      if (i < p - 1) { e += candles[i].c; continue; }
      if (i === p - 1) { e = (e + candles[i].c) / p; } else { e = candles[i].c * k + e * (1 - k); }
      out[i] = e;
    }
  }
  return out;
}

export type MaCross = { ts: number; dir: 1 | -1 }; // 1 = fast crossed above slow (buy), -1 = below (sell)

/**
 * Real crossovers between two aligned MA series: the candle where the fast line ends up on the other side of the
 * slow line than it was on its last clear side. A touch that goes back to the same side is not a cross, and a
 * flat stretch where both lines are equal (illiquid stocks / options) never makes one. "Equal" allows for float noise.
 */
export function maCrossings(fast: number[], slow: number[]): { i: number; dir: 1 | -1 }[] {
  const out: { i: number; dir: 1 | -1 }[] = [];
  let side = 0; // last clear side: 1 = fast above, -1 = fast below, 0 = not known yet
  for (let i = 0; i < fast.length; i++) {
    if (!Number.isFinite(fast[i]) || !Number.isFinite(slow[i])) { side = 0; continue; }
    const d = fast[i] - slow[i];
    if (Math.abs(d) <= 1e-9 * Math.max(1, Math.abs(slow[i]))) continue; // equal: keep the previous side
    const now = d > 0 ? 1 : -1;
    if (side !== 0 && now !== side) out.push({ i, dir: now });
    side = now;
  }
  return out;
}

/**
 * Crossover of a fast and a slow moving average on the last *closed* candle. The final candle is still forming
 * (live), so it is ignored: its close moves with every tick and a cross on it could appear and vanish again.
 * Returns the cross on candle n-2, or null when there isn't one / not enough history.
 */
export function latestMaCross(candles: Closed[], kind: 'sma' | 'ema', fast: number, slow: number): MaCross | null {
  const n = candles.length;
  if (n < 3 || !(fast >= 1) || !(slow >= 1) || fast === slow) return null;
  // Full history (not a tail window) so the EMA seeds exactly like the lines the chart draws.
  const last = maCrossings(calcMA(kind, fast, candles), calcMA(kind, slow, candles)).pop();
  return last && last.i === n - 2 ? { ts: candles[last.i].ts, dir: last.dir } : null;
}
