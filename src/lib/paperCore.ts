/**
 * Paper trading rules (fake money), as pure functions over a `Paper` account. Used by the server
 * (src/lib/server/paperService.ts) which persists the account in MongoDB, and by the browser for types/helpers.
 *  - Delivery: buy adds to a position at the weighted average price; sell reduces it and books profit/loss.
 *  - Intraday: you may sell a stock you do not hold (short). The sale value is blocked as margin and the
 *    position must be closed (bought back) the same day; it is squared off automatically at 3:20 PM IST,
 *    or at that day's closing price if the app is opened later.
 * Instruments are keyed by scrip code, so anything the price API can quote works the same way.
 */
export const START_CASH = 100000; // ₹1 lakh
export const SQUARE_OFF_MIN = 15 * 60 + 20; // 3:20 PM IST

export type Position = { code: string; name: string; qty: number; avg: number };
/** Open intraday short: sold at `entry`, must be bought back on the same IST day (`day`). */
export type Short = { code: string; name: string; qty: number; entry: number; day: number };
export type Trade = {
  id: number;
  ts: number;
  side: 'BUY' | 'SELL';
  product?: 'INTRADAY'; // absent = delivery
  auto?: boolean; // closed by the automatic square-off
  code: string;
  name: string;
  qty: number;
  price: number;
  realized: number; // profit/loss booked by this trade (0 for buys / intraday entries)
};
export type Paper = { cash: number; positions: Position[]; shorts: Short[]; trades: Trade[]; realized: number };

export const freshAccount = (): Paper => ({ cash: START_CASH, positions: [], shorts: [], trades: [], realized: 0 });

const IST = 5.5 * 3600000;
const DAY = 86400000;
export const istDayOf = (ms: number) => Math.floor((ms + IST) / DAY);
export const istMinutes = (ms: number) => Math.floor(((ms + IST) % DAY) / 60000);

const OPEN_MIN = 9 * 60 + 15; // 9:15 AM IST
const CLOSE_MIN = 15 * 60 + 30; // 3:30 PM IST

/** NSE/BSE regular session: Mon–Fri, 9:15 AM–3:30 PM IST. Exchange holidays are not known here. */
export function marketOpen(ms = Date.now()): boolean {
  const weekday = (istDayOf(ms) + 4) % 7; // 1970-01-01 was a Thursday; 0 = Sunday
  if (weekday === 0 || weekday === 6) return false;
  const m = istMinutes(ms);
  return m >= OPEN_MIN && m < CLOSE_MIN;
}

export type Result = { ok: true } | { ok: false; error: string };
/** Outcome of a pure account transition: the next account, or an error. */
export type Outcome = { ok: true; next: Paper } | { ok: false; error: string };

const CLOSED = { ok: false as const, error: 'Market is closed. Trading is allowed Mon–Fri, 9:15 AM–3:30 PM IST.' };

const record = (p: Paper, t: Omit<Trade, 'id' | 'ts'>, now: number): Trade[] =>
  [{ id: now + Math.random(), ts: now, ...t }, ...p.trades].slice(0, 500);

const badInput = (qty: number, price: number) => {
  if (!Number.isInteger(qty) || qty <= 0) return { ok: false as const, error: 'Quantity must be a whole number above 0' };
  if (!(price > 0)) return { ok: false as const, error: 'No price available yet' };
  return null;
};

type StockRef = { code: string; name: string };

/** Delivery buy / sell. */
export function placeOrder(p: Paper, side: 'BUY' | 'SELL', stock: StockRef, qty: number, price: number, now = Date.now()): Outcome {
  if (!marketOpen(now)) return CLOSED;
  const bad = badInput(qty, price);
  if (bad) return bad;
  const value = qty * price;
  const held = p.positions.find((x) => x.code === stock.code);
  let realized = 0;
  let positions: Position[];
  let cash: number;

  if (side === 'BUY') {
    if (value > p.cash + 1e-9) return { ok: false, error: `Not enough cash (₹${p.cash.toFixed(2)} available)` };
    cash = p.cash - value;
    positions = held
      ? p.positions.map((x) => x.code === stock.code
          ? { ...x, qty: x.qty + qty, avg: (x.avg * x.qty + value) / (x.qty + qty) }
          : x)
      : [...p.positions, { code: stock.code, name: stock.name, qty, avg: price }];
  } else {
    if (!held || held.qty < qty) return { ok: false, error: `You only hold ${held?.qty ?? 0} of ${stock.name}` };
    cash = p.cash + value;
    realized = (price - held.avg) * qty;
    positions = p.positions
      .map((x) => (x.code === stock.code ? { ...x, qty: x.qty - qty } : x))
      .filter((x) => x.qty > 0);
  }

  return {
    ok: true,
    next: {
      ...p, cash, positions,
      trades: record(p, { side, code: stock.code, name: stock.name, qty, price, realized }, now),
      realized: p.realized + realized,
    },
  };
}

/** Intraday sell without holding the stock (short). The sale value is blocked as margin until it is closed. */
export function openShort(p: Paper, stock: StockRef, qty: number, price: number, now = Date.now()): Outcome {
  if (!marketOpen(now)) return CLOSED;
  const bad = badInput(qty, price);
  if (bad) return bad;
  const margin = qty * price;
  if (margin > p.cash + 1e-9) return { ok: false, error: `Not enough margin (₹${p.cash.toFixed(2)} available)` };
  const day = istDayOf(now);
  const open = p.shorts.find((s) => s.code === stock.code && s.day === day);
  const shorts = open
    ? p.shorts.map((s) => s === open ? { ...s, qty: s.qty + qty, entry: (s.entry * s.qty + margin) / (s.qty + qty) } : s)
    : [...p.shorts, { code: stock.code, name: stock.name, qty, entry: price, day }];
  return {
    ok: true,
    next: {
      ...p, shorts, cash: p.cash - margin,
      trades: record(p, { side: 'SELL', product: 'INTRADAY', code: stock.code, name: stock.name, qty, price, realized: 0 }, now),
    },
  };
}

/** Buy back (part of) an intraday short at `price`, releasing the margin and booking profit/loss. */
export function closeShort(p: Paper, code: string, qty: number, price: number, auto = false, now = Date.now()): Outcome {
  const bad = badInput(qty, price);
  if (bad) return bad;
  const s = p.shorts.find((x) => x.code === code);
  if (!s || s.qty < qty) return { ok: false, error: 'No such intraday position' };
  const realized = (s.entry - price) * qty;
  const shorts = p.shorts
    .map((x) => (x === s ? { ...x, qty: x.qty - qty } : x))
    .filter((x) => x.qty > 0);
  return {
    ok: true,
    next: {
      ...p, shorts,
      cash: p.cash + s.entry * qty + realized,
      trades: record(p, { side: 'BUY', product: 'INTRADAY', auto: auto || undefined, code, name: s.name, qty, price, realized }, now),
      realized: p.realized + realized,
    },
  };
}

/**
 * Squares off intraday shorts that are due: from 3:20 PM IST on the entry day, or straight away if the entry
 * day is over (at that day's closing price when known, otherwise the latest price).
 */
export function squareOffDue(
  p: Paper,
  prices: Record<string, number>,
  dayCloses: Record<string, Record<number, number>>,
  now = Date.now(),
): Paper {
  const today = istDayOf(now);
  let acc = p;
  for (const s of p.shorts) {
    let px: number | undefined;
    if (s.day < today) px = dayCloses[s.code]?.[s.day] ?? prices[s.code];
    else if (istMinutes(now) >= SQUARE_OFF_MIN) px = prices[s.code];
    if (!px) continue;
    const r = closeShort(acc, s.code, s.qty, px, true, now);
    if (r.ok) acc = r.next;
  }
  return acc;
}

export const inr = (n: number) =>
  `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
