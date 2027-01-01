import type { Paper } from './paperStore';
import { istDay } from './useLastPrices';

/**
 * Whole-portfolio numbers for the delivery holdings. A position without a price yet is counted at cost
 * so totals don't jump while prices load (`priced` says how many have one).
 */
export function buildPortfolio(paper: Paper, prices: Record<string, number>, prevs: Record<string, number>) {
  const today = istDay(Date.now());
  const rows = paper.positions.map((p) => {
    const ltp = prices[p.code];
    const prev = prevs[p.code];
    // An F&O delivery short gains when the price falls: its value is the blocked margin plus that gain.
    const dir = p.short ? -1 : 1;
    const invested = p.qty * p.avg;
    const value = ltp == null ? null : p.short ? invested + (p.avg - ltp) * p.qty : p.qty * ltp; // stocks: unchanged
    const pnl = value != null ? value - invested : null;
    // Shares bought today count from the price you paid, older shares from yesterday's close
    // (what a real broker shows as today's P&L). For a short, the opening trade is the SELL.
    const opening = p.short ? 'SELL' : 'BUY';
    let bt = 0;
    let btCost = 0;
    for (const t of paper.trades) {
      if (t.code !== p.code || t.product === 'INTRADAY' || istDay(t.ts) !== today) continue;
      if (t.side === opening) { bt += t.qty; btCost += t.qty * t.price; }
      else { const f = bt ? Math.min(t.qty, bt) : 0; btCost -= f * (btCost / (bt || 1)); bt -= f; }
    }
    bt = Math.min(bt, p.qty);
    const older = p.qty - bt;
    const todayAvg = bt ? btCost / bt : 0;
    const canDay = ltp != null && (older === 0 || prev != null);
    const dayAmt = canDay ? dir * (older * (ltp - (prev ?? 0)) + bt * (ltp - todayAvg)) : null;
    const dayBase = canDay ? older * (prev ?? 0) + bt * todayAvg : 0;
    return {
      ...p, ltp, invested, value, pnl,
      pnlPct: pnl != null ? (pnl / invested) * 100 : null,
      dayChg: dayAmt != null && p.qty ? dayAmt / p.qty : null, // per share, blended
      dayPct: dayAmt != null && dayBase ? (dayAmt / dayBase) * 100 : null,
      dayAmt,
      dayBase,
    };
  });

  const invested = rows.reduce((s, r) => s + r.invested, 0);
  const current = rows.reduce((s, r) => s + (r.value ?? r.invested), 0);
  const day = rows.reduce((s, r) => s + (r.dayAmt ?? 0), 0);
  const dayBase = rows.reduce((s, r) => s + r.dayBase, 0);
  return {
    rows, invested, current, day, dayBase,
    total: current - invested,
    priced: rows.filter((r) => r.ltp != null).length,
  };
}
