import type { Bar } from './candlePatterns';

/** Market structure: every confirmed swing high / low is labelled by how it compares with the previous one of its kind. */
export type StructKind = 'HH' | 'HL' | 'LH' | 'LL';

export type StructPoint = { i: number; kind: StructKind; price: number };

export type StructSettings = {
  swing: number; // candles on each side a high / low must beat to count as a swing point
  showHH: boolean; // higher high  (bullish)
  showHL: boolean; // higher low   (bullish)
  showLH: boolean; // lower high   (bearish)
  showLL: boolean; // lower low    (bearish)
};

export const STRUCT_DEFAULTS: StructSettings = { swing: 5, showHH: true, showHL: true, showLH: true, showLL: true };
export const STRUCT_SWING_LIMITS = [1, 50] as const;

/**
 * Swing highs / lows are fractals: a high that is above the `swing` candles before it and not below the `swing` after it
 * (so a flat top gives one point, not two). A swing is only known once `swing` more candles have closed, so the newest
 * labels appear that many candles late. The first swing of each kind has nothing to compare with and is not labelled.
 */
export function findStructure(bars: Bar[], s: StructSettings): StructPoint[] {
  const { swing } = s;
  const n = bars.length;
  const out: StructPoint[] = [];
  let lastHigh: number | null = null;
  let lastLow: number | null = null;
  for (let i = swing; i < n - swing; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - swing; j <= i + swing && (isHigh || isLow); j++) {
      if (j === i) continue;
      const left = j < i;
      if (left ? bars[j].h >= bars[i].h : bars[j].h > bars[i].h) isHigh = false;
      if (left ? bars[j].l <= bars[i].l : bars[j].l < bars[i].l) isLow = false;
    }
    if (isHigh) {
      const h = bars[i].h;
      if (lastHigh !== null && h !== lastHigh) {
        const kind: StructKind = h > lastHigh ? 'HH' : 'LH';
        if (kind === 'HH' ? s.showHH : s.showLH) out.push({ i, kind, price: h });
      }
      lastHigh = h;
    }
    if (isLow) {
      const l = bars[i].l;
      if (lastLow !== null && l !== lastLow) {
        const kind: StructKind = l > lastLow ? 'HL' : 'LL';
        if (kind === 'HL' ? s.showHL : s.showLL) out.push({ i, kind, price: l });
      }
      lastLow = l;
    }
  }
  return out;
}
