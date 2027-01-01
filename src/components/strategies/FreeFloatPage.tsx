import { useMemo, useState } from 'react';
import type { Stock } from '../StockSearch';
import { useLastPrices } from '../../lib/useLastPrices';
import { inr } from '../../lib/paperCore';
import { freeFloat } from '../../lib/strategies';
import { cls, n2, num, pct, signedInr } from '../../lib/format';
import StrategyLayout from './StrategyLayout';
import StockPicker from './StockPicker';

export default function FreeFloatPage() {
  const [stock, setStock] = useState<Stock | null>(null);
  return (
    <StrategyLayout active="free-float">
      <StockPicker stock={stock} onSelect={setStock} />
      <FreeFloatTab stock={stock} />
    </StrategyLayout>
  );
}

function FreeFloatTab({ stock }: { stock: Stock | null }) {
  const [qty, setQty] = useState('');
  const [buy, setBuy] = useState('');
  const { prices, error } = useLastPrices(stock ? [stock.code] : []);

  const price = (stock ? prices[stock.code] : undefined) ?? NaN; // always the live price
  const q = num(qty), b = num(buy);
  const ok = q > 0 && b > 0 && price > 0;
  const r = useMemo(() => (ok ? freeFloat(q, b, price) : null), [ok, q, b, price]);

  return (
    <section className="dash-card st-card">
      <h2>Free float</h2>
      <p className="dash-empty">Sell just enough shares to take your whole investment back, and keep the rest, which cost you nothing.</p>

      <div className="st-form">
        <label>Quantity
          <input type="number" min="0" step="1" inputMode="decimal" value={qty} placeholder="e.g. 50"
            onChange={(e) => setQty(e.target.value)} />
        </label>
        <label>Bought at (₹)
          <input type="number" min="0" step="0.01" inputMode="decimal" value={buy} placeholder="e.g. 100"
            onChange={(e) => setBuy(e.target.value)} />
        </label>
      </div>
      {error && !(price > 0) && <p className="msg-err st-note">Could not load the price: {error}</p>}

      {!stock && <p className="dash-empty">Pick a stock above; its live price is used.</p>}
      {stock && (
        <div className="dash-stats">
          <div className="dash-stat">
            <span>Current price · {stock.name}</span>
            <b>{price > 0 ? inr(price) : 'loading…'}</b>
          </div>
        </div>
      )}
      {!r && stock && <p className="dash-empty">Enter the quantity and the price you bought at.</p>}

      {r && (
        <>
          <div className="dash-stats">
            <div className="dash-stat"><span>Principal (invested)</span><b>{inr(r.cost)}</b></div>
            <div className="dash-stat"><span>Current value</span><b>{inr(r.value)}</b></div>
            <div className="dash-stat">
              <span>Profit / loss</span>
              <b className={cls(r.profit)}>{signedInr(r.profit)} ({pct(r.returnPct)})</b>
            </div>
          </div>

          {r.inProfit ? (
            <div className="dash-stats">
              <div className="dash-stat"><span>Sell</span><b>{n2(r.sell)} shares</b></div>
              <div className="dash-stat"><span>Hold</span><b className="up">{n2(r.hold)} shares</b></div>
            </div>
          ) : (
            <p className="st-note">
              The price ({inr(price)}) is not above your buying price ({inr(b)}), so there is no profit to take out yet.
              Free float works once the price is higher than what you paid.
            </p>
          )}
          {r.inProfit && (
            <p className="st-note">
              Selling {n2(r.sell)} of {n2(q)} shares at {inr(price)} returns your {inr(r.cost)}; the {n2(r.hold)} shares
              you keep are all profit. Brokerage, taxes and price movement while you sell are not included.
            </p>
          )}
        </>
      )}
    </section>
  );
}
