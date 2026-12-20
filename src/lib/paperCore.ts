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

/**
 * Every position is one order with an order id (`oid`). Buying more of a stock you already hold adds to the same
 * order (same oid); selling it all closes the order, and a later buy opens a new one. Orders are closed by oid.
 */
export type Position = { oid: string; code: string; name: string; qty: number; avg: number };
/** Open intraday short: sold at `entry`, must be bought back on the same IST day (`day`). Selling more adds to the same order. */
export type Short = { oid: string; code: string; name: string; qty: number; entry: number; day: number };
export type Trade = {
  id: number;
  oid?: string; // the order this trade belongs to (absent on trades from before order ids)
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
export type Paper = {
  cash: number; positions: Position[]; shorts: Short[]; trades: Trade[]; realized: number;
  signals?: string[]; // recent automatic-trade signal ids already executed (see DUP_SIGNAL): a signal can only fill once
};

/** Error returned when an automatic-trade signal id was already executed (another tab / device got there first). */
export const DUP_SIGNAL = 'Signal already executed';

/** New order id: short, readable, unique enough per account (time part + random part). */
export const newOid = (now = Date.now()): string =>
  (now % 36 ** 5).toString(36).toUpperCase().padStart(5, '0') + Math.random().toString(36).slice(2, 4).toUpperCase();

/** Gives positions saved before order ids existed a stable id (kept as-is once written back). */
export function withOids(p: Paper): Paper {
  if (p.positions.every((x) => x.oid) && p.shorts.every((x) => x.oid)) return p;
  return {
    ...p,
    positions: p.positions.map((x) => (x.oid ? x : { ...x, oid: `H-${x.code}` })),
    shorts: p.shorts.map((x) => (x.oid ? x : { ...x, oid: `S-${x.code}-${x.day}` })),
  };
}

export const freshAccount = (): Paper => ({ cash: START_CASH, positions: [], shorts: [], trades: [], realized: 0, signals: [] });

const IST = 5.5 * 3600000;
const DAY = 86400000;
export const istDayOf = (ms: number) => Math.floor((ms + IST) / DAY);
export const istMinutes = (ms: number) => Math.floor(((ms + IST) % DAY) / 60000);

const OPEN_MIN = 9 * 60 + 15; // 9:15 AM IST
const CLOSE_MIN = 15 * 60 + 30; // 3:30 PM IST: cash market (stocks)
const FNO_CLOSE_MIN = 15 * 60 + 40; // 3:40 PM IST: NSE index / stock derivatives (NFO_ codes), since 3 Aug 2026

/** True for NSE F&O contracts (scrip codes like NFO_51011). */
export const isFno = (code?: string) => !!code && code.startsWith('NFO_');

/**
 * Regular session: Mon–Fri from 9:15 AM IST; 3:30 PM close for stocks, 3:40 PM for F&O contracts (pass the scrip
 * `code`). Exchange holidays are not known here.
 */
export function marketOpen(ms = Date.now(), code?: string): boolean {
  const weekday = (istDayOf(ms) + 4) % 7; // 1970-01-01 was a Thursday; 0 = Sunday
  if (weekday === 0 || weekday === 6) return false;
  const m = istMinutes(ms);
  return m >= OPEN_MIN && m < (isFno(code) ? FNO_CLOSE_MIN : CLOSE_MIN);
}

export const closedMessage = (code?: string) =>
  `Market is closed. Trading is allowed Mon–Fri, 9:15 AM–${isFno(code) ? '3:40' : '3:30'} PM IST.`;

export type Result = { ok: true; oid?: string } | { ok: false; error: string };
/** Outcome of a pure account transition: the next account, or an error. */
export type Outcome = { ok: true; next: Paper } | { ok: false; error: string };

const closed = (code?: string) => ({ ok: false as const, error: closedMessage(code) });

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
  if (!marketOpen(now, stock.code)) return closed(stock.code);
  const bad = badInput(qty, price);
  if (bad) return bad;
  const value = qty * price;
  const held = p.positions.find((x) => x.code === stock.code);
  const oid = held?.oid ?? newOid(now); // buying more adds to the order you already have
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
      : [...p.positions, { oid, code: stock.code, name: stock.name, qty, avg: price }];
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
      trades: record(p, { side, oid, code: stock.code, name: stock.name, qty, price, realized }, now),
      realized: p.realized + realized,
    },
  };
}

/** Intraday sell without holding the stock (short). The sale value is blocked as margin until it is closed. */
export function openShort(p: Paper, stock: StockRef, qty: number, price: number, now = Date.now()): Outcome {
  if (!marketOpen(now, stock.code)) return closed(stock.code);
  const bad = badInput(qty, price);
  if (bad) return bad;
  const margin = qty * price;
  if (margin > p.cash + 1e-9) return { ok: false, error: `Not enough margin (₹${p.cash.toFixed(2)} available)` };
  const day = istDayOf(now);
  const open = p.shorts.find((s) => s.code === stock.code && s.day === day);
  const oid = open?.oid ?? newOid(now); // selling more the same day adds to the same order
  const shorts = open
    ? p.shorts.map((s) => s === open ? { ...s, qty: s.qty + qty, entry: (s.entry * s.qty + margin) / (s.qty + qty) } : s)
    : [...p.shorts, { oid, code: stock.code, name: stock.name, qty, entry: price, day }];
  return {
    ok: true,
    next: {
      ...p, shorts, cash: p.cash - margin,
      trades: record(p, { side: 'SELL', product: 'INTRADAY', oid, code: stock.code, name: stock.name, qty, price, realized: 0 }, now),
    },
  };
}

/** Buy back (part of) an intraday short at `price`, releasing the margin and booking profit/loss. */
export function closeShort(p: Paper, code: string, qty: number, price: number, auto = false, now = Date.now(), oid?: string): Outcome {
  const bad = badInput(qty, price);
  if (bad) return bad;
  const s = p.shorts.find((x) => (oid ? x.oid === oid : x.code === code));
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
      trades: record(p, { side: 'BUY', product: 'INTRADAY', auto: auto || undefined, oid: s.oid, code, name: s.name, qty, price, realized }, now),
      realized: p.realized + realized,
    },
  };
}

/** Closes one whole order by its order id (a holding is sold, an intraday sell is bought back) at `price`. */
export function exitOrder(p: Paper, oid: string, price: number, auto = false, now = Date.now()): Outcome {
  const h = p.positions.find((x) => x.oid === oid);
  if (h) return placeOrder(p, 'SELL', { code: h.code, name: h.name }, h.qty, price, now);
  const s = p.shorts.find((x) => x.oid === oid);
  if (s) return marketOpen(now, s.code) ? closeShort(p, s.code, s.qty, price, auto, now, oid) : closed(s.code);
  return { ok: false, error: `Order #${oid} is already closed` };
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
