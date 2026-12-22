import { useEffect } from 'react';
import { create, useStore } from 'zustand';
import { freshAccount, type Paper, type Result } from './paperCore';
import type { OrderInput } from './schemas/paper';
import { paperService } from '../services/paperService';

/**
 * Paper trading (fake money). The account lives in MongoDB and every change goes through the /api/paper/* routes,
 * which hold the trading rules (see paperCore.ts). This module keeps an in-memory copy for React.
 */
export { START_CASH, inr, marketOpen, istDayOf, DUP_SIGNAL, isFno, closedMessage, intradayPnl } from './paperCore';
export type { Paper, Position, Short, Trade, Result } from './paperCore';

// `loaded` is false until the first answer from the server; until then the default account is shown.
const store = create<{ account: Paper; loaded: boolean }>(() => ({ account: freshAccount(), loaded: false }));
const get = (): Paper => store.getState().account;
const set = (next: Paper) => store.setState({ account: next, loaded: true });
let loading: Promise<void> | null = null;

/** Always re-reads the account from the database and returns it (use before an automatic order decides what to do). */
export async function fetchAccount(): Promise<Paper> {
  await loadAccount(true);
  return get();
}

/** Loads the account from the server (once; pass `force` to reload). */
export function loadAccount(force = false): Promise<void> {
  if (store.getState().loaded && !force) return Promise.resolve();
  return (loading ??= paperService.getAccount()
    .then(({ data }) => { if (data.account) set(data.account); })
    .catch(() => { /* keep showing the default until the next attempt */ })
    .finally(() => { loading = null; }));
}

/** The paper account for React. Loads it from the server on first use. */
export function usePaper(): Paper {
  useEffect(() => { void loadAccount(); }, []);
  return useStore(store, (s) => s.account);
}

async function order(payload: OrderInput): Promise<Result> {
  try {
    const { data } = await paperService.placeOrder(payload);
    if (data.account) set(data.account);
    return data.ok ? { ok: true, oid: data.account?.trades[0]?.oid } : { ok: false, error: data.error ?? 'Order failed' };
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
    const { data } = await paperService.squareOff({ prices, dayCloses });
    if (data.changed && data.account) set(data.account);
  } catch { /* retried on the next price refresh */ } finally {
    squaring = false;
  }
}

export async function resetAccount() {
  const { data } = await paperService.resetAccount();
  if (data.account) set(data.account);
}
