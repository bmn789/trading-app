import { useState } from 'react';
import { closeShort, closedMessage, exitOrder, inr, isFno, marketOpen, openLong, openShort, placeOrder, usePaper } from '../lib/paperStore';

type Product = 'DELIVERY' | 'INTRADAY';

/**
 * Buy / Sell buttons for one stock. Orders fill at `price` (the latest live price).
 * Both can be Delivery (buy / sell shares you hold; F&O contracts can also be sold without holding) or Intraday (buy or
 * sell without holding; must be closed the same day).
 */
export default function TradeButtons({ stock, price, exitOid, orderQty = 0, entrySide, intraday: intradayRow }: {
  stock: { code: string; name: string } | null;
  price: number | null;
  /** Order id this row belongs to. Shows an Exit button that closes the whole order (so the opposite-side button is hidden). */
  exitOid?: string;
  /** Shares in that order: the most Exit can close (the user picks all or part of it). */
  orderQty?: number;
  /** With `exitOid`: the side that adds to the order (BUY for a holding / intraday buy, SELL for an intraday sell). */
  entrySide?: 'BUY' | 'SELL';
  /** The order is an intraday one, so the ticket opens on Intraday. */
  intraday?: boolean;
}) {
  const paper = usePaper();
  const [side, setSide] = useState<'BUY' | 'SELL' | null>(null);
  const [product, setProduct] = useState<Product>('DELIVERY');
  const [qty, setQty] = useState('1');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [exitQty, setExitQty] = useState('1');
  const [exitError, setExitError] = useState('');

  if (!stock) return null;
  const tradable = marketOpen(Date.now(), stock.code); // F&O contracts trade until 3:40 PM, stocks until 3:30 PM
  const pos = paper.positions.find((p) => p.code === stock.code);
  const held = pos && !pos.short ? pos.qty : 0; // shares / contracts held (long)
  const shortHeld = pos?.short ? pos.qty : 0; // F&O contracts sold without holding them (delivery short)
  const fno = isFno(stock.code);
  const n = parseInt(qty, 10) || 0;
  const cost = price ? n * price : 0;
  const maxBuy = price ? Math.floor(paper.cash / price) : 0;
  const intraday = side != null && product === 'INTRADAY';
  // Delivery sell of an F&O contract that is not held: opens a short (margin blocked), unlike a stock, which must be held.
  const fnoShortSell = side === 'SELL' && !intraday && fno && held === 0;
  // Delivery buy while short: buys the short back.
  const coversShort = side === 'BUY' && !intraday && shortHeld > 0;

  const open = (s: 'BUY' | 'SELL') => {
    setSide(s);
    setProduct(intradayRow || (s === 'SELL' && held === 0 && !shortHeld) ? 'INTRADAY' : 'DELIVERY');
    setQty('1');
    setError('');
    setDone('');
  };
  const submit = async () => {
    if (!side || price == null || busy) return;
    setBusy(true);
    const r = await (intraday ? (side === 'BUY' ? openLong(stock, n, price) : openShort(stock, n, price)) : placeOrder(side, stock, n, price));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDone(`${intraday ? (side === 'BUY' ? 'Intraday bought' : 'Intraday sold') : side === 'BUY' ? (coversShort ? 'Bought back' : 'Bought') : 'Sold'} ${n} × ${stock.name} @ ${inr(price)}`);
    setError('');
    setSide(null);
    window.setTimeout(() => setDone(''), 4000);
  };

  const xn = parseInt(exitQty, 10) || 0;
  const openExit = () => { setExitQty(String(orderQty)); setExitError(''); setDone(''); setExiting(true); };
  /** Closes all or part of the order (`exitOid`) at the live price. */
  const exit = async () => {
    if (!exitOid || price == null || busy) return;
    if (!Number.isInteger(xn) || xn < 1 || xn > orderQty) return setExitError(`Enter a quantity between 1 and ${orderQty}`);
    setBusy(true);
    const r = await (xn === orderQty
      ? exitOrder(exitOid, price)
      : intradayRow
        ? closeShort(stock.code, xn, price, false, undefined, exitOid)
        : placeOrder(entrySide === 'SELL' ? 'BUY' : 'SELL', stock, xn, price)); // a delivery short is closed by buying it back
    setBusy(false);
    if (!r.ok) return setExitError(r.error);
    setExiting(false);
    setDone(`Exited ${xn} × ${stock.name} @ ${inr(price)}`);
    window.setTimeout(() => setDone(''), 4000);
  };

  return (
    <>
      <div className="trade-btns">
        {(!exitOid || entrySide !== 'SELL') && (
          <button type="button" className="buy" disabled={price == null || !tradable}
            title={tradable ? undefined : closedMessage(stock.code)} onClick={() => open('BUY')}>{exitOid ? 'Add' : 'Buy'}</button>
        )}
        {(!exitOid || entrySide === 'SELL') && (
          <button type="button" className="sell" disabled={price == null || !tradable}
            title={tradable ? undefined : closedMessage(stock.code)} onClick={() => open('SELL')}>{exitOid ? 'Add' : 'Sell'}</button>
        )}
        {exitOid && (
          <button type="button" className="exit" disabled={price == null || !tradable || busy}
            title={tradable ? `Exit order #${exitOid} (all or part)` : closedMessage(stock.code)} onClick={openExit}>Exit</button>
        )}
        {done && <span className="msg-ok text-xs">{done}</span>}
      </div>

      {exiting && exitOid && price != null && (
        <div className="modal-backdrop" onClick={() => setExiting(false)}>
          <div className="modal modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">Exit {stock.name}</div>
            <div className="set-body">
              <div className="set-row"><span>Price</span><b>{inr(price)}</b></div>
              <label className="set-row">Quantity to exit
                <input type="number" min={1} max={orderQty} step={1} value={exitQty} autoFocus
                  onChange={(e) => setExitQty(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && exit()} />
              </label>
              <div className="qty-chips">
                <button type="button" className="qty-chip" onClick={() => setExitQty(String(orderQty))}>All ({orderQty})</button>
              </div>
              <div className="set-row"><span>Exit value</span><b>{inr(xn * price)}</b></div>
              <div className="set-row text-muted"><span>Remaining after exit</span><span>{Math.max(orderQty - xn, 0)}</span></div>
              {exitError && <div className="msg-err px-2 py-1 text-xs">{exitError}</div>}
            </div>
            <div className="set-foot">
              <button type="button" className="btn-ghost" onClick={() => setExiting(false)}>Cancel</button>
              <button type="button" className="exit" disabled={busy} onClick={exit}>{xn === orderQty ? 'Confirm Exit' : `Exit ${xn || ''} ${xn === 1 ? 'share' : 'shares'}`}</button>
            </div>
          </div>
        </div>
      )}

      {side && price != null && (
        <div className="modal-backdrop" onClick={() => setSide(null)}>
          <div className="modal modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">{side === 'BUY' ? 'Buy' : 'Sell'} {stock.name}</div>
            <div className="set-body">
              <div className="tp-seg">
                <button type="button" className={product === 'DELIVERY' ? `on ${side === 'BUY' ? 'buy' : 'sell'}` : ''}
                  onClick={() => { setProduct('DELIVERY'); setError(''); }}>Delivery</button>
                <button type="button" className={product === 'INTRADAY' ? `on ${side === 'BUY' ? 'buy' : 'sell'}` : ''}
                  onClick={() => { setProduct('INTRADAY'); setError(''); }}>Intraday</button>
              </div>
              <div className="set-row"><span>Price</span><b>{inr(price)}</b></div>
              <label className="set-row">Quantity
                <input type="number" min={1} step={1} value={qty} autoFocus
                  onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
              </label>
              <div className="qty-chips">
                {side === 'SELL' && held > 0 && (
                  <button type="button" className="qty-chip" onClick={() => { setProduct('DELIVERY'); setQty(String(held)); }}>All ({held})</button>
                )}
                {coversShort && (
                  <button type="button" className="qty-chip" onClick={() => setQty(String(shortHeld))}>All ({shortHeld})</button>
                )}
                {(side === 'BUY' || intraday || fnoShortSell) && (
                  <button type="button" className="qty-chip" onClick={() => setQty(String(Math.max(maxBuy, 1)))}>Max ({maxBuy})</button>
                )}
              </div>
              <div className="set-row">
                <span>{intraday || fnoShortSell ? 'Margin blocked' : side === 'BUY' ? (coversShort ? 'Buy-back value' : 'Cost') : 'Proceeds'}</span><b>{inr(cost)}</b>
              </div>
              <div className="set-row text-muted"><span>Cash available</span><span>{inr(paper.cash)}</span></div>
              <div className="set-row text-muted"><span>{shortHeld ? 'You are short' : 'You hold'}</span><span>{shortHeld || held}</span></div>
              {fnoShortSell && (
                <div className="ms-note">Delivery sell without holding: opens a short, carried over until you buy it back. You profit if the price falls.</div>
              )}
              {coversShort && <div className="ms-note">Buying closes your short (up to {shortHeld}).</div>}
              {intraday && (
                <div className="ms-note">
                  {side === 'BUY'
                    ? 'Intraday: you buy first and sell later. You must close it today. It is squared off automatically at 3:20 PM; you profit if the price rises.'
                    : 'Intraday: you sell first and buy back later. You must close it today. It is squared off automatically at 3:20 PM; you profit if the price falls.'}
                </div>
              )}
              {error && <div className="msg-err px-2 py-1 text-xs">{error}</div>}
            </div>
            <div className="set-foot">
              <button type="button" className="btn-ghost" onClick={() => setSide(null)}>Cancel</button>
              <button type="button" className={side === 'BUY' ? 'buy' : 'sell'} disabled={busy} onClick={submit}>
                Confirm {intraday ? `Intraday ${side === 'BUY' ? 'Buy' : 'Sell'}` : side === 'BUY' ? 'Buy' : 'Sell'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
