import { closeShort, inr, intradayPnl, usePaper } from '../lib/paperStore';
import TradeButtons from './TradeButtons';

const cls = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const signed = (n: number) => `${n > 0 ? '+' : ''}${inr(n)}`;

/** Open intraday positions (sold first = "Buy to close", bought first = "Sell to close"). `compact` = narrow list for the right menu. */
export default function IntradayPositions({ prices, compact = false }: { prices: Record<string, number>; compact?: boolean }) {
  const { shorts } = usePaper();

  const rows = shorts.map((s) => {
    const ltp = prices[s.code];
    const pnl = ltp != null ? intradayPnl(s, ltp) : null; // short: profit when the price falls · long: when it rises
    return { ...s, ltp, pnl, pct: pnl != null ? (pnl / (s.entry * s.qty)) * 100 : null };
  });

  if (!rows.length) return <p className={compact ? 'ms-note' : 'dash-empty p-5'}>No open intraday positions.</p>;

  const close = (r: (typeof rows)[number]) => r.ltp != null && closeShort(r.code, r.qty, r.ltp, false, undefined, r.oid);
  const closeLabel = (r: (typeof rows)[number]) => (r.long ? 'Sell to close' : 'Buy to close');
  const note = <p className="ms-note">Close before 3:20 PM; open positions are squared off automatically.</p>;

  if (compact) {
    return (
      <>
        <ul className="tp-hold">
          {rows.map((r) => (
            <li key={r.oid}>
              <div><b>{r.name}</b><small>{r.qty} {r.long ? 'bought' : 'sold'} @ {inr(r.entry)} · #{r.oid}</small></div>
              <div className="tp-pl">
                <span>{r.ltp != null ? inr(r.ltp) : '…'}</span>
                <small className={r.pnl != null ? cls(r.pnl) : ''}>{r.pnl != null ? signed(r.pnl) : '…'}</small>
                <button type="button" className="btn-ghost tp-close" disabled={r.ltp == null} onClick={() => close(r)}>{closeLabel(r)}</button>
              </div>
            </li>
          ))}
        </ul>
        {note}
      </>
    );
  }

  return (
    <div className="dash-scroll">
      <table className="hd-table">
        <thead>
          <tr><th>Company</th><th>Market price</th><th>Returns (%)</th><th>Margin (Entry)</th><th /></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.oid}>
              <td className="co">
                <b>{r.name}</b>
                <small>{r.qty} {r.qty === 1 ? 'share' : 'shares'} • Intraday {r.long ? 'buy' : 'sell'} @ {inr(r.entry)} • #{r.oid}</small>
              </td>
              <td><b>{r.ltp != null ? inr(r.ltp) : '…'}</b></td>
              <td className={r.pnl != null ? cls(r.pnl) : ''}>
                <b>{r.pnl != null ? signed(r.pnl) : '…'}</b>
                {r.pct != null && <small>{Math.abs(r.pct).toFixed(2)}%</small>}
              </td>
              <td><b>{inr(r.entry * r.qty)}</b></td>
              <td className="dash-act">
                <TradeButtons stock={r} price={r.ltp ?? null} exitOid={r.oid} orderQty={r.qty} entrySide={r.long ? 'BUY' : 'SELL'} intraday />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="p-3">{note}</div>
    </div>
  );
}
