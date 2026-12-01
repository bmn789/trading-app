import { useSyncExternalStore } from 'react';

/**
 * Paper trading (fake money) kept in localStorage.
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

const KEY = 'paper.account.v1';
const fresh = (): Paper => ({ cash: START_CASH, positions: [], shorts: [], trades: [], realized: 0 });

const IST = 5.5 * 3600000;
const DAY = 86400000;
export const istDayOf = (ms: number) => Math.floor((ms + IST) / DAY);
const istMinutes = (ms: number) => Math.floor(((ms + IST) % DAY) / 60000);

const OPEN_MIN = 9 * 60 + 15; // 9:15 AM IST
const CLOSE_MIN = 15 * 60 + 30; // 3:30 PM IST

/** NSE/BSE regular session: Mon–Fri, 9:15 AM–3:30 PM IST. Exchange holidays are not known here. */
export function marketOpen(ms = Date.now()): boolean {
  const weekday = (istDayOf(ms) + 4) % 7; // 1970-01-01 was a Thursday; 0 = Sunday
  if (weekday === 0 || weekday === 6) return false;
  const m = istMinutes(ms);
  return m >= OPEN_MIN && m < CLOSE_MIN;
}
const CLOSED: Result = { ok: false, error: 'Market is closed. Selling is allowed Mon–Fri, 9:15 AM–3:30 PM IST.' };

let cache: Paper | null = null;
const listeners = new Set<() => void>();

const read = (): Paper => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v.cash === 'number' && Array.isArray(v.positions) && Array.isArray(v.trades)) {
      return { realized: 0, shorts: [], ...v };
    }
  } catch { /* ignore */ }
  return fresh();
};

const get = (): Paper => (cache ??= read());
const set = (next: Paper) => {
  cache = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  listeners.forEach((l) => l());
};

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  // Another tab changed the account.
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) { cache = null; cb(); }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
};

const SERVER: Paper = fresh();
export const usePaper = (): Paper => useSyncExternalStore(subscribe, get, () => SERVER);

export type Result = { ok: true } | { ok: false; error: string };

const record = (p: Paper, t: Omit<Trade, 'id' | 'ts'>): Trade[] =>
  [{ id: Date.now() + Math.random(), ts: Date.now(), ...t }, ...p.trades].slice(0, 500);

const badInput = (qty: number, price: number): Result | null => {
  if (!Number.isInteger(qty) || qty <= 0) return { ok: false, error: 'Quantity must be a whole number above 0' };
  if (!(price > 0)) return { ok: false, error: 'No price available yet' };
  return null;
};

/** Delivery buy / sell. */
export function placeOrder(side: 'BUY' | 'SELL', stock: { code: string; name: string }, qty: number, price: number): Result {
  if (side === 'SELL' && !marketOpen()) return CLOSED;
  const bad = badInput(qty, price);
  if (bad) return bad;
  const p = get();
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

  set({
    ...p, cash, positions,
    trades: record(p, { side, code: stock.code, name: stock.name, qty, price, realized }),
    realized: p.realized + realized,
  });
  return { ok: true };
}

/** Intraday sell without holding the stock (short). The sale value is blocked as margin until it is closed. */
export function openShort(stock: { code: string; name: string }, qty: number, price: number): Result {
  if (!marketOpen()) return CLOSED;
  const bad = badInput(qty, price);
  if (bad) return bad;
  const p = get();
  const margin = qty * price;
  if (margin > p.cash + 1e-9) return { ok: false, error: `Not enough margin (₹${p.cash.toFixed(2)} available)` };
  const day = istDayOf(Date.now());
  const open = p.shorts.find((s) => s.code === stock.code && s.day === day);
  const shorts = open
    ? p.shorts.map((s) => s === open ? { ...s, qty: s.qty + qty, entry: (s.entry * s.qty + margin) / (s.qty + qty) } : s)
    : [...p.shorts, { code: stock.code, name: stock.name, qty, entry: price, day }];
  set({
    ...p, shorts, cash: p.cash - margin,
    trades: record(p, { side: 'SELL', product: 'INTRADAY', code: stock.code, name: stock.name, qty, price, realized: 0 }),
  });
  return { ok: true };
}

/** Buy back (part of) an intraday short at `price`, releasing the margin and booking profit/loss. */
export function closeShort(code: string, qty: number, price: number, auto = false): Result {
  const bad = badInput(qty, price);
  if (bad) return bad;
  const p = get();
  const s = p.shorts.find((x) => x.code === code);
  if (!s || s.qty < qty) return { ok: false, error: 'No such intraday position' };
  const realized = (s.entry - price) * qty;
  const shorts = p.shorts
    .map((x) => (x === s ? { ...x, qty: x.qty - qty } : x))
    .filter((x) => x.qty > 0);
  set({
    ...p, shorts,
    cash: p.cash + s.entry * qty + realized,
    trades: record(p, { side: 'BUY', product: 'INTRADAY', auto: auto || undefined, code, name: s.name, qty, price, realized }),
    realized: p.realized + realized,
  });
  return { ok: true };
}

/**
 * Squares off intraday shorts that are due: from 3:20 PM IST on the entry day, or straight away if the entry
 * day is over (at that day's closing price when known, otherwise the latest price).
 */
export function squareOffDue(prices: Record<string, number>, dayCloses: Record<string, Record<number, number>>) {
  const now = Date.now();
  const today = istDayOf(now);
  for (const s of get().shorts) {
    if (s.day < today) {
      const px = dayCloses[s.code]?.[s.day] ?? prices[s.code];
      if (px) closeShort(s.code, s.qty, px, true);
    } else if (istMinutes(now) >= SQUARE_OFF_MIN && prices[s.code]) {
      closeShort(s.code, s.qty, prices[s.code], true);
    }
  }
}

export const resetAccount = () => set(fresh());

export const inr = (n: number) =>
  `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
