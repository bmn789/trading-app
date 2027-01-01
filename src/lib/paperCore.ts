/**
 * Virtual trading rules (fake money), as pure functions over a `Paper` account. Used by the server
 * (src/lib/server/paperService.ts) which persists the account in MongoDB, and by the browser for types/helpers.
 *  - Delivery: buy adds to a position at the weighted average price; sell reduces it and books profit/loss.
 *    Stocks can only sell what they hold. F&O contracts may also be sold first (a delivery short: margin blocked,
 *    carried over, closed by a BUY).
 *  - Intraday: you may sell a stock you do not hold (short) or buy it first (long). The trade value is blocked
 *    as margin and the position must be closed (bought back / sold) the same day; it is squared off automatically
 *    at 3:20 PM IST, or at that day's closing price if the app is opened later.
 * Instruments are keyed by scrip code, so anything the price API can quote works the same way.
 */
export const START_CASH = 100000; // ₹1 lakh
export const SQUARE_OFF_MIN = 15 * 60 + 20; // 3:20 PM IST

/**
 * Every position is one order with an order id (`oid`). Buying more of a stock you already hold adds to the same
 * order (same oid); selling it all closes the order, and a later buy opens a new one. Orders are closed by oid.
 */
export type Position = {
  oid: string; code: string; name: string; qty: number; avg: number;
  /**
   * F&O only: a delivery short, opened by selling a contract you do not hold. `avg` is the price it was sold at, the
   * trade value is blocked as margin, and it is bought back (BUY) to close. Unlike intraday it is carried over, not squared off.
   */
  short?: boolean;
};
/**
 * Open intraday position, closed on the same IST day (`day`). Default is a short: sold at `entry`, bought back later.
 * `long: true` is the other way round: bought at `entry`, sold later. Trading more adds to the same order.
 */
export type Short = { oid: string; code: string; name: string; qty: number; entry: number; day: number; long?: boolean };

/** Profit / loss of (part of) an intraday position at `price`: a long gains when the price rises, a short when it falls. */
export const intradayPnl = (s: { entry: number; qty: number; long?: boolean }, price: number, qty = s.qty) =>
  (s.long ? price - s.entry : s.entry - price) * qty;
export type Trade = {
  id: number;
  oid?: string; // the order this trade belongs to (absent on trades from before order ids)
  ts: number;
  side: 'BUY' | 'SELL';
  product?: 'INTRADAY'; // absent = delivery
  long?: boolean; // intraday trade of a long position (BUY opens it, SELL closes it); absent = a short (SELL opens, BUY closes)
  auto?: boolean; // closed by the automatic square-off
  short?: boolean; // delivery trade of an F&O short (SELL opens it, BUY closes it); absent = a normal delivery trade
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

/**
 * Delivery buy / sell. Stocks can only sell what is held. F&O contracts (futures / options) can also be sold without
 * holding them: that opens a delivery short (see `Position.short`), which a BUY closes.
 */
export function placeOrder(p: Paper, side: 'BUY' | 'SELL', stock: StockRef, qty: number, price: number, now = Date.now()): Outcome {
  if (!marketOpen(now, stock.code)) return closed(stock.code);
  const bad = badInput(qty, price);
  if (bad) return bad;
  const value = qty * price;
  const held = p.positions.find((x) => x.code === stock.code);
  const oid = held?.oid ?? newOid(now); // buying more adds to the order you already have
  if (held?.short) return deliveryShort(p, side, held, qty, price, now);
  if (side === 'SELL' && !held && isFno(stock.code)) return deliveryShort(p, side, { oid, code: stock.code, name: stock.name, qty: 0, avg: price, short: true }, qty, price, now);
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

/**
 * A delivery short in an F&O contract. `pos` is the existing short, or a new one with qty 0. SELL opens / adds to it
 * (the trade value is blocked as margin); BUY buys back all or part of it, releasing the margin and booking profit / loss
 * (the contract falling is a profit). A contract can't be long and short at once, so BUY never adds to a long here.
 */
function deliveryShort(p: Paper, side: 'BUY' | 'SELL', pos: Position, qty: number, price: number, now: number): Outcome {
  const value = qty * price;
  const base = { short: true as const, oid: pos.oid, code: pos.code, name: pos.name, qty, price };
  if (side === 'SELL') {
    if (value > p.cash + 1e-9) return { ok: false, error: `Not enough margin (₹${p.cash.toFixed(2)} available)` };
    const isNew = !p.positions.some((x) => x.oid === pos.oid);
    const positions = isNew
      ? [...p.positions, { ...pos, qty, avg: price }]
      : p.positions.map((x) => x.oid === pos.oid ? { ...x, qty: x.qty + qty, avg: (x.avg * x.qty + value) / (x.qty + qty) } : x);
    return { ok: true, next: { ...p, positions, cash: p.cash - value, trades: record(p, { side, ...base, realized: 0 }, now) } };
  }
  if (pos.qty < qty) return { ok: false, error: `You are short only ${pos.qty} of ${pos.name}` };
  const realized = (pos.avg - price) * qty;
  const positions = p.positions.map((x) => (x.oid === pos.oid ? { ...x, qty: x.qty - qty } : x)).filter((x) => x.qty > 0);
  return {
    ok: true,
    next: { ...p, positions, cash: p.cash + pos.avg * qty + realized, trades: record(p, { side, ...base, realized }, now), realized: p.realized + realized },
  };
}

/**
 * Opens (or adds to) an intraday position without holding the stock: `side` SELL = short, BUY = long.
 * The trade value is blocked as margin until it is closed. A stock can't be long and short on the same day at once:
 * trade against an open intraday position by closing it first.
 */
export function openIntraday(p: Paper, side: 'BUY' | 'SELL', stock: StockRef, qty: number, price: number, now = Date.now()): Outcome {
  if (!marketOpen(now, stock.code)) return closed(stock.code);
  const bad = badInput(qty, price);
  if (bad) return bad;
  const long = side === 'BUY';
  const day = istDayOf(now);
  const same = p.shorts.find((s) => s.code === stock.code && s.day === day);
  if (same && !!same.long !== long) {
    return { ok: false, error: `You already have an intraday ${same.long ? 'buy' : 'sell'} in ${stock.name}. Close it first` };
  }
  const margin = qty * price;
  if (margin > p.cash + 1e-9) return { ok: false, error: `Not enough margin (₹${p.cash.toFixed(2)} available)` };
  const oid = same?.oid ?? newOid(now); // trading more the same day adds to the same order
  const shorts = same
    ? p.shorts.map((s) => s === same ? { ...s, qty: s.qty + qty, entry: (s.entry * s.qty + margin) / (s.qty + qty) } : s)
    : [...p.shorts, { oid, code: stock.code, name: stock.name, qty, entry: price, day, ...(long ? { long: true } : {}) }];
  return {
    ok: true,
    next: {
      ...p, shorts, cash: p.cash - margin,
      trades: record(p, { side, product: 'INTRADAY', ...(long ? { long: true } : {}), oid, code: stock.code, name: stock.name, qty, price, realized: 0 }, now),
    },
  };
}

/** Intraday sell without holding the stock (short). */
export const openShort = (p: Paper, stock: StockRef, qty: number, price: number, now = Date.now()): Outcome =>
  openIntraday(p, 'SELL', stock, qty, price, now);

/**
 * Closes (part of) an intraday position at `price`, releasing the margin and booking profit/loss:
 * buys back a short, or sells a long. Pass `oid` to pick the order (otherwise the first one in this stock).
 */
export function closeShort(p: Paper, code: string, qty: number, price: number, auto = false, now = Date.now(), oid?: string): Outcome {
  const bad = badInput(qty, price);
  if (bad) return bad;
  const s = p.shorts.find((x) => (oid ? x.oid === oid : x.code === code));
  if (!s || s.qty < qty) return { ok: false, error: 'No such intraday position' };
  const realized = intradayPnl(s, price, qty);
  const shorts = p.shorts
    .map((x) => (x === s ? { ...x, qty: x.qty - qty } : x))
    .filter((x) => x.qty > 0);
  return {
    ok: true,
    next: {
      ...p, shorts,
      cash: p.cash + s.entry * qty + realized,
      trades: record(p, { side: s.long ? 'SELL' : 'BUY', product: 'INTRADAY', ...(s.long ? { long: true } : {}), auto: auto || undefined, oid: s.oid, code: s.code, name: s.name, qty, price, realized }, now),
      realized: p.realized + realized,
    },
  };
}

/** Closes one whole order by its order id (a holding is sold, an intraday sell is bought back, an intraday buy is sold) at `price`. */
export function exitOrder(p: Paper, oid: string, price: number, auto = false, now = Date.now()): Outcome {
  const h = p.positions.find((x) => x.oid === oid);
  if (h) return placeOrder(p, h.short ? 'BUY' : 'SELL', { code: h.code, name: h.name }, h.qty, price, now);
  const s = p.shorts.find((x) => x.oid === oid);
  if (s) return marketOpen(now, s.code) ? closeShort(p, s.code, s.qty, price, auto, now, oid) : closed(s.code);
  return { ok: false, error: `Order #${oid} is already closed` };
}

/**
 * Squares off intraday positions (short or long) that are due: from 3:20 PM IST on the entry day, or straight away if the entry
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
    const r = closeShort(acc, s.code, s.qty, px, true, now, s.oid);
    if (r.ok) acc = r.next;
  }
  return acc;
}

export const inr = (n: number) =>
  `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
