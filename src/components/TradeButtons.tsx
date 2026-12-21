import { useState } from 'react';
import { closedMessage, inr, marketOpen, openLong, openShort, placeOrder, usePaper } from '../lib/paperStore';

type Product = 'DELIVERY' | 'INTRADAY';

/**
 * Buy / Sell buttons for one stock. Orders fill at `price` (the latest live price).
 * Both can be Delivery (buy / sell shares you hold) or Intraday (buy or sell without holding; must be closed the same day).
 */
export default function TradeButtons({ stock, price }: { stock: { code: string; name: string } | null; price: number | null }) {
  const paper = usePaper();
  const [side, setSide] = useState<'BUY' | 'SELL' | null>(null);
  const [product, setProduct] = useState<Product>('DELIVERY');
  const [qty, setQty] = useState('1');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  if (!stock) return null;
  const tradable = marketOpen(Date.now(), stock.code); // F&O contracts trade until 3:40 PM, stocks until 3:30 PM
  const held = paper.positions.find((p) => p.code === stock.code)?.qty ?? 0;
  const n = parseInt(qty, 10) || 0;
  const cost = price ? n * price : 0;
  const maxBuy = price ? Math.floor(paper.cash / price) : 0;
  const intraday = side != null && product === 'INTRADAY';

  const open = (s: 'BUY' | 'SELL') => {
    setSide(s);
    setProduct(s === 'SELL' && held === 0 ? 'INTRADAY' : 'DELIVERY');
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
    setDone(`${intraday ? (side === 'BUY' ? 'Intraday bought' : 'Intraday sold') : side === 'BUY' ? 'Bought' : 'Sold'} ${n} × ${stock.name} @ ${inr(price)}`);
    setError('');
    setSide(null);
    window.setTimeout(() => setDone(''), 4000);
  };

  return (
    <>
      <div className="trade-btns">
        <button type="button" className="buy" disabled={price == null || !tradable}
          title={tradable ? undefined : closedMessage(stock.code)} onClick={() => open('BUY')}>Buy</button>
        <button type="button" className="sell" disabled={price == null || !tradable}
          title={tradable ? undefined : closedMessage(stock.code)} onClick={() => open('SELL')}>Sell</button>
        {done && <span className="msg-ok text-xs">{done}</span>}
      </div>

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
                {(side === 'BUY' || intraday) && (
                  <button type="button" className="qty-chip" onClick={() => setQty(String(Math.max(maxBuy, 1)))}>Max ({maxBuy})</button>
                )}
              </div>
              <div className="set-row">
                <span>{intraday ? 'Margin blocked' : side === 'BUY' ? 'Cost' : 'Proceeds'}</span><b>{inr(cost)}</b>
              </div>
              <div className="set-row text-muted"><span>Cash available</span><span>{inr(paper.cash)}</span></div>
              <div className="set-row text-muted"><span>You hold</span><span>{held}</span></div>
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
