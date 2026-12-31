import { useEffect, useMemo, useState } from 'react';
import StockSearch, { loadStocks, type Stock } from './StockSearch';
import { useLastPrices } from '../lib/useLastPrices';
import { inr } from '../lib/paperCore';
import { freeFloat, futureDiff, futuresOf, tickerOf } from '../lib/strategies';

const n2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cls = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const sgn = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '');
const pct = (n: number) => `${sgn(n)}${n2(Math.abs(n))}%`;
const signedInr = (n: number) => `${n > 0 ? '+' : ''}${inr(n)}`;
/** '' / garbage -> NaN, so "not entered yet" is told apart from 0 */
const num = (s: string) => (s.trim() === '' ? NaN : Number(s));

type TabId = 'free-float' | 'future-diff';
const TABS: { id: TabId; label: string }[] = [
  { id: 'free-float', label: 'Free float' },
  { id: 'future-diff', label: 'Future diff' },
];

export default function Strategies() {
  const [tab, setTab] = useState<TabId>('free-float');
  const [stock, setStock] = useState<Stock | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  return (
    <main className="dash">
      <div className="dash-head">
        <div>
          <h1>Strategies</h1>
          <p>Pick a stock and work out what to do with it.</p>
        </div>
      </div>

      <div className="seg st-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''}
            onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>

      <div className="st-pick">
        <span className="st-lbl">Stock</span>
        <button type="button" className="search-btn" onClick={() => setSearchOpen(true)}>
          <span aria-hidden>🔍</span> {stock ? stock.name : 'Search stock'}
          {stock && <small>{stock.code}</small>}
        </button>
      </div>
      <StockSearch open={searchOpen} onClose={() => setSearchOpen(false)}
        onSelect={(s) => { setStock(s); setSearchOpen(false); }} />

      {tab === 'free-float' ? <FreeFloatTab stock={stock} /> : <FutureDiffTab stock={stock} />}
    </main>
  );
}

// ── 1. Free float ──────────────────────────────────────────────────────────────────────────────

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

// ── 2. Future diff ─────────────────────────────────────────────────────────────────────────────

function FutureDiffTab({ stock }: { stock: Stock | null }) {
  const [all, setAll] = useState<Stock[]>([]);
  useEffect(() => { loadStocks().then(setAll); }, []);

  const ticker = stock ? tickerOf(stock) : '';
  const futures = useMemo(() => futuresOf(ticker, all), [ticker, all]);
  const codes = useMemo(() => (stock && futures.length ? [stock.code, ...futures.map((f) => f.code)] : []), [stock, futures]);
  const { prices, error } = useLastPrices(codes);
  const spot = stock ? prices[stock.code] : undefined;
  const now = Date.now();

  return (
    <section className="dash-card st-card">
      <h2>Future diff</h2>
      <p className="dash-empty">
        How much higher (or lower) each futures contract trades than the stock itself, and what that gap is worth over a year.
      </p>

      {!stock && <p className="dash-empty">Pick a stock above. Its futures are found automatically.</p>}
      {stock && !ticker && (
        <p className="st-note">Pick the stock itself (for example "One 97 Communications Ltd"), not an option or futures contract.</p>
      )}
      {stock && ticker && all.length > 0 && !futures.length && (
        <p className="st-note">{stock.name} has no futures contracts (it is not in the F&amp;O list).</p>
      )}
      {error && <p className="msg-err st-note">Could not load prices: {error}</p>}

      {stock && futures.length > 0 && (
        <>
          <div className="dash-stats">
            <div className="dash-stat"><span>{ticker} spot</span><b>{spot !== undefined ? inr(spot) : 'loading…'}</b></div>
          </div>
          <div className="dash-scroll">
            <table className="dash-table">
              <thead>
                <tr><th>Contract</th><th>Futures price</th><th>Diff (₹)</th><th>Diff %</th><th>Days left</th><th>Annualised</th></tr>
              </thead>
              <tbody>
                {futures.map((f) => {
                  const fp = prices[f.code];
                  const d = spot !== undefined && fp !== undefined ? futureDiff(spot, fp, f.expiry, now) : null;
                  return (
                    <tr key={f.code}>
                      <td>{f.label}<small>{f.code}</small></td>
                      <td>{fp !== undefined ? inr(fp) : '…'}</td>
                      <td className={d ? cls(d.diff) : ''}>{d ? `${sgn(d.diff)}${n2(Math.abs(d.diff))}` : '…'}</td>
                      <td className={d ? cls(d.diffPct) : ''}>{d ? pct(d.diffPct) : '…'}</td>
                      <td>{d ? n2(d.daysLeft) : '…'}</td>
                      <td className={d ? cls(d.annualPct) : ''}><b>{d ? pct(d.annualPct) : '…'}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="st-note">
            Diff % = (futures − spot) ÷ spot. Annualised = Diff % × 365 ÷ days left (simple, not compounded): what you would earn
            a year if you bought the stock, sold this future and held to expiry. Prices are the latest traded prices; costs,
            margin and dividends are not included.
          </p>
        </>
      )}
    </section>
  );
}
