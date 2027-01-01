import { useEffect, useMemo, useState } from 'react';
import { loadStocks, type Stock } from '../StockSearch';
import { useLastPrices } from '../../lib/useLastPrices';
import { inr } from '../../lib/paperCore';
import { futureDiff, futuresOf, tickerOf } from '../../lib/strategies';
import { cls, n2, pct, sgn } from '../../lib/format';
import StrategyLayout from './StrategyLayout';
import StockPicker from './StockPicker';
import FuturesScanner from './FuturesScanner';

export default function FutureDiffPage() {
  const [stock, setStock] = useState<Stock | null>(null);
  return (
    <StrategyLayout active="future-diff">
      <StockPicker stock={stock} onSelect={setStock} />
      <FutureDiffTab stock={stock} />
      <FuturesScanner />
    </StrategyLayout>
  );
}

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
                      <td>
                        <a className="fs-link" href={`/symbol?scrip=${encodeURIComponent(f.code)}`} title={`Open ${f.name} in the terminal`}>{f.label}</a>
                        <small>{f.code}</small>
                      </td>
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
