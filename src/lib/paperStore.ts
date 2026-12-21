import { useSyncExternalStore } from 'react';
import { freshAccount, type Paper, type Result } from './paperCore';

/**
 * Paper trading (fake money). The account lives in MongoDB and every change goes through the /api/paper/* routes,
 * which hold the trading rules (see paperCore.ts). This module keeps an in-memory copy for React.
 */
export { START_CASH, inr, marketOpen, istDayOf, DUP_SIGNAL, isFno, closedMessage, intradayPnl } from './paperCore';
export type { Paper, Position, Short, Trade, Result } from './paperCore';

let cache: Paper | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const SERVER: Paper = freshAccount();
const get = (): Paper => cache ?? SERVER;
const set = (next: Paper) => {
  cache = next;
  listeners.forEach((l) => l());
};

async function api<T>(url: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    credentials: 'same-origin',
  });
  const body = (await res.json().catch(() => ({}))) as T;
  if (res.status === 401 && !location.pathname.startsWith('/login') && !location.pathname.startsWith('/signup')) {
    location.href = '/login';
  }
  return { status: res.status, body };
}

/** Always re-reads the account from the database and returns it (use before an automatic order decides what to do). */
export async function fetchAccount(): Promise<Paper> {
  await loadAccount(true);
  return get();
}

/** Loads the account from the server (once; pass `force` to reload). */
export function loadAccount(force = false): Promise<void> {
  if (cache && !force) return Promise.resolve();
  return (loading ??= api<{ account?: Paper }>('/api/paper/account')
    .then(({ body }) => { if (body.account) set(body.account); })
    .catch(() => { /* keep showing the default until the next attempt */ })
    .finally(() => { loading = null; }));
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  void loadAccount();
  return () => { listeners.delete(cb); };
};

export const usePaper = (): Paper => useSyncExternalStore(subscribe, get, () => SERVER);

type OrderResponse = { ok?: boolean; error?: string; account?: Paper };

async function order(payload: Record<string, unknown>): Promise<Result> {
  try {
    const { body } = await api<OrderResponse>('/api/paper/orders', { method: 'POST', body: JSON.stringify(payload) });
    if (body.account) set(body.account);
    return body.ok ? { ok: true, oid: body.account?.trades[0]?.oid } : { ok: false, error: body.error ?? 'Order failed' };
  } catch {
    return { ok: false, error: 'Network error. Please try again.' };
  }
}

// `signal` (automatic trades only): unique id of the signal behind the order. The server refuses to fill the same
// signal twice, so duplicate tabs / retries can't double-trade.

/** Delivery buy / sell. */
export const placeOrder = (side: 'BUY' | 'SELL', stock: { code: string; name: string }, qty: number, price: number, signal?: string) =>
  order({ type: side === 'BUY' ? 'buy' : 'sell', code: stock.code, name: stock.name, qty, price, signal });

/** Intraday sell without holding the stock (short). */
export const openShort = (stock: { code: string; name: string }, qty: number, price: number, signal?: string) =>
  order({ type: 'short', code: stock.code, name: stock.name, qty, price, signal });

/** Intraday buy without holding the stock (long): sell it back the same day. */
export const openLong = (stock: { code: string; name: string }, qty: number, price: number, signal?: string) =>
  order({ type: 'ibuy', code: stock.code, name: stock.name, qty, price, signal });

/** Close (part of) an intraday position: buys back a short, or sells a long. `oid` picks the order. */
export const closeShort = (code: string, qty: number, price: number, auto = false, signal?: string, oid?: string) =>
  order({ type: 'cover', code, qty, price, auto, signal, oid });

/** Closes the whole order with this order id (sells a holding / buys back an intraday sell). */
export const exitOrder = (oid: string, price: number, signal?: string, auto = false) =>
  order({ type: 'exit', oid, price, auto, signal });

let squaring = false;
/** Asks the server to square off intraday shorts that are due. */
export async function squareOffDue(prices: Record<string, number>, dayCloses: Record<string, Record<number, number>>) {
  if (squaring) return;
  squaring = true;
  try {
    const { body } = await api<{ account?: Paper; changed?: boolean }>('/api/paper/squareoff', {
      method: 'POST', body: JSON.stringify({ prices, dayCloses }),
    });
    if (body.changed && body.account) set(body.account);
  } catch { /* retried on the next price refresh */ } finally {
    squaring = false;
  }
}

export async function resetAccount() {
  const { body } = await api<{ account?: Paper }>('/api/paper/account', { method: 'DELETE' });
  if (body.account) set(body.account);
}
