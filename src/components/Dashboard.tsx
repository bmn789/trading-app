import { useMemo } from 'react';
import { useLastPrices } from '../lib/useLastPrices';
import { buildPortfolio } from '../lib/portfolio';
import { useSquareOff } from '../lib/useSquareOff';
import IntradayPositions from './IntradayPositions';
import { inr, resetAccount, usePaper } from '../lib/paperStore';
import { saveChartState } from '../lib/chartStore';
import TradeButtons from './TradeButtons';

const cls = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '');
const pct = (n: number) => `${sign(n)}${Math.abs(n).toFixed(2)}%`;
const signedNum = (n: number) => `${sign(n)}${Math.abs(n).toFixed(2)}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${inr(n)}`;

/** Link to the chart page with this stock preselected (the chart restores its last stock from the server). */
function StockLink({ code, name }: { code: string; name: string }) {
  return (
    <a href={`/symbol?scrip=${encodeURIComponent(code)}`} className="stock-link" title={`Open ${name} chart`}
      onClick={() => saveChartState({ stock: { code, name } })}>{name}</a>
  );
}

export default function Dashboard() {
  const paper = usePaper();
  const codes = useMemo(
    () => [...new Set([...paper.positions.map((p) => p.code), ...paper.shorts.map((s) => s.code)])],
    [paper.positions, paper.shorts],
  );
  const { prices, prevs, dayCloses, error } = useLastPrices(codes);
  useSquareOff(prices, dayCloses);

  const { rows, invested, current, total, day, dayBase } = buildPortfolio(paper, prices, prevs);

  const reset = () => {
    if (window.confirm('Reset the paper account? This clears all positions and trades and restores ₹1,00,000.')) resetAccount();
  };

  return (
    <main className="dash">
      <section className="hd-top">
        <div className="hd-row">
          <div>
            <div className="hd-label">HOLDINGS ({rows.length})</div>
            <div className="hd-big">{inr(current)}</div>
          </div>
          <button type="button" className="btn-ghost" onClick={reset}>Reset account</button>
        </div>
        <div className="hd-stats">
          <div><span>Invested value</span><b>{inr(invested)}</b></div>
          <div><span>Available cash</span><b>{inr(paper.cash)}</b></div>
          <div className="r">
            <span>1D returns</span>
            <b className={cls(day)}>{signed(day)} ({pct(dayBase ? (day / dayBase) * 100 : 0)})</b>
          </div>
          <div className="r">
            <span>Total returns</span>
            <b className={cls(total)}>{signed(total)} ({pct(invested ? (total / invested) * 100 : 0)})</b>
          </div>
        </div>
      </section>

      <h2 className="hd-sec-title">Holdings ({rows.length})</h2>
      <section className="hd-list">
        {error && <div className="msg-err m-3 px-2 py-1 text-xs">Price refresh failed: {error}</div>}
        {rows.length === 0 ? (
          <p className="dash-empty p-5">No holdings yet. Open the <a href="/symbol">terminal</a>, pick a stock and press Buy.</p>
        ) : (
          <div className="dash-scroll">
            <table className="hd-table">
              <thead>
                <tr><th>Company</th><th>Market price (1D%)</th><th>Returns (%)</th><th>Current (Invested)</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.code}>
                    <td className="co">
                      <b><StockLink code={r.code} name={r.name} /></b>
                      <small>{r.qty} {r.qty === 1 ? 'share' : 'shares'} • Avg. {inr(r.avg)} • #{r.oid}</small>
                    </td>
                    <td>
                      <b>{r.ltp != null ? inr(r.ltp) : '…'}</b>
                      {r.dayChg != null && (
                        <small className={cls(r.dayChg)}>{signedNum(r.dayChg)} ({Math.abs(r.dayPct!).toFixed(2)}%)</small>
                      )}
                    </td>
                    <td className={r.pnl != null ? cls(r.pnl) : ''}>
                      <b>{r.pnl != null ? signed(r.pnl) : '…'}</b>
                      {r.pnlPct != null && <small>{Math.abs(r.pnlPct).toFixed(2)}%</small>}
                    </td>
                    <td>
                      <b>{r.value != null ? inr(r.value) : '…'}</b>
                      <small>{inr(r.invested)}</small>
                    </td>
                    <td className="dash-act"><TradeButtons stock={r} price={r.ltp ?? null} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <h2 className="hd-sec-title">Intraday ({paper.shorts.length})</h2>
      <section className="hd-list"><IntradayPositions prices={prices} /></section>

      <section className="dash-card">
        <h2>Trade history</h2>
        {paper.trades.length === 0 ? (
          <p className="dash-empty">No trades yet.</p>
        ) : (
          <div className="dash-scroll">
            <table className="dash-table">
              <thead><tr><th>Time</th><th>Type</th><th>Side</th><th>Stock</th><th>Qty</th><th>Price</th><th>Value</th><th>Realised P&L</th></tr></thead>
              <tbody>
                {paper.trades.map((t) => (
                  <tr key={t.id}>
                    <td>{new Date(t.ts).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                    <td><span className={`ty ${t.product === 'INTRADAY' ? 'ty-intraday' : 'ty-delivery'}`}>{t.product === 'INTRADAY' ? 'Intraday' : 'Delivery'}</span></td>
                    <td className={t.side === 'BUY' ? 'up' : 'down'}><b>{t.side}</b>{t.auto && <small>Auto</small>}</td>
                    <td><StockLink code={t.code} name={t.name} /></td>
                    <td>{t.qty}</td>
                    <td>{inr(t.price)}</td>
                    <td>{inr(t.qty * t.price)}</td>
                    {/* P&L is booked when a position is closed: a delivery SELL, the BUY that buys back an intraday sell, or the SELL that closes an intraday buy */}
                    {(() => {
                      const closes = t.product === 'INTRADAY' ? t.side === (t.long ? 'SELL' : 'BUY') : t.side === 'SELL';
                      return <td className={closes ? cls(t.realized) : ''}>{closes ? inr(t.realized) : '—'}</td>;
                    })()}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
