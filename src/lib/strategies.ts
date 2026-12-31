import type { Stock } from '../components/StockSearch';

/**
 * Free float: you bought `qty` shares at `buy`, the price is now `price`. Selling `cost / price` shares gives back
 * exactly what you paid, and the shares that are left cost you nothing ("free float", house money).
 * Fees and taxes are ignored.
 */
export type FreeFloat = {
  cost: number;
  value: number;
  profit: number;
  returnPct: number;
  /** false when the price is not above the buy price: nothing can be taken out for free */
  inProfit: boolean;
  /** exact (fractional) split: sell proceeds == cost */
  sell: number;
  hold: number;
};

export function freeFloat(qty: number, buy: number, price: number): FreeFloat {
  const cost = qty * buy;
  const value = qty * price;
  const profit = value - cost;
  const inProfit = price > buy;
  const sell = inProfit ? cost / price : 0;
  return {
    cost, value, profit,
    returnPct: cost ? (profit / cost) * 100 : 0,
    inProfit,
    sell, hold: inProfit ? qty - sell : qty,
  };
}

// ── Future Diff ────────────────────────────────────────────────────────────────────────────────

export type FutureContract = { code: string; name: string; expiry: number; label: string };

/** NIFTY / BANKNIFTY futures hang off the index rows, whose names carry no ticker. */
const INDEX_TICKER: Record<string, string> = { 'Nifty 50': 'NIFTY', 'Nifty Bank': 'BANKNIFTY' };

/** The exchange ticker of a stock: "One 97 Communications Ltd (PAYTM)" -> PAYTM. '' when the name carries none. */
export function tickerOf(stock: Stock): string {
  if (INDEX_TICKER[stock.name]) return INDEX_TICKER[stock.name];
  const m = /\(([^,()]+)(?:,[^()]*)?\)\s*$/.exec(stock.name);
  return m ? m[1].trim() : '';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Futures expire at 15:30 IST (= 10:00 UTC) on their expiry day. */
const expiryMs = (day: number, mon: string, year: number) => Date.UTC(year, MONTHS.indexOf(mon), day, 10, 0, 0);

/** The live futures of a ticker, nearest expiry first, found among the "CUPID 23 Feb 2027 FUT" rows of the scrip list. */
export function futuresOf(ticker: string, all: Stock[], now = Date.now()): FutureContract[] {
  if (!ticker) return [];
  const prefix = `${ticker} `; // the space keeps BAJAJ from matching BAJAJ-AUTO
  const out: FutureContract[] = [];
  for (const s of all) {
    if (!s.name.startsWith(prefix) || !s.name.endsWith(' FUT')) continue;
    const m = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4}) FUT$/.exec(s.name.slice(prefix.length));
    if (!m || !MONTHS.includes(m[2])) continue;
    const expiry = expiryMs(+m[1], m[2], +m[3]);
    if (expiry > now) out.push({ code: s.code, name: s.name, expiry, label: `${m[1].padStart(2, '0')} ${m[2]} ${m[3]}` });
  }
  return out.sort((a, b) => a.expiry - b.expiry);
}

export type FutureDiff = {
  diff: number;
  diffPct: number;
  daysLeft: number;
  /** diff % scaled to a year (simple, not compounded): diffPct * 365 / daysLeft */
  annualPct: number;
};

/** Futures price against the spot price. Buying the stock and selling the future locks the diff in at expiry. */
export function futureDiff(spot: number, future: number, expiry: number, now = Date.now()): FutureDiff {
  const diff = future - spot;
  const diffPct = spot ? (diff / spot) * 100 : 0;
  const daysLeft = Math.max((expiry - now) / 86400000, 0);
  return { diff, diffPct, daysLeft, annualPct: daysLeft > 0 ? (diffPct * 365) / daysLeft : 0 };
}
