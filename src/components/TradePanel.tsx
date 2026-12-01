import { useMemo, useState } from 'react';
import { inr, usePaper } from '../lib/paperStore';
import { useLastPrices } from '../lib/useLastPrices';
import { buildPortfolio } from '../lib/portfolio';
import { useSquareOff } from '../lib/useSquareOff';
import IntradayPositions from './IntradayPositions';
import TradeButtons from './TradeButtons';

const cls = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n).toFixed(2)}%`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${inr(n)}`;

/** Right-menu Trade tab: Buy / Sell buttons (open the order dialog) plus holdings and profit / loss. */
export default function TradePanel({ stock, price }: { stock: { code: string; name: string } | null; price: number | null }) {
  const paper = usePaper();
  const [tab, setTab] = useState<'holdings' | 'intraday'>('holdings');
  const codes = useMemo(
    () => [...new Set([...paper.positions.map((p) => p.code), ...paper.shorts.map((s) => s.code)])],
    [paper.positions, paper.shorts],
  );
  const { prices, prevs, dayCloses } = useLastPrices(codes);
  useSquareOff(prices, dayCloses);

  // The stock on the chart uses the live chart price; the others use the polled last price.
  const livePrices = stock && price != null ? { ...prices, [stock.code]: price } : prices;
  const { rows, invested, current, total, day, dayBase, priced } = buildPortfolio(paper, livePrices, prevs);

  return (
    <div className="tp">
      {stock ? (
        <>
          <div className="tp-head">
            <b>{stock.name}</b>
            <span>{price != null ? inr(price) : 'No price'}</span>
          </div>
          <TradeButtons stock={stock} price={price} />
        </>
      ) : (
        <p className="ms-note">Pick a stock on the chart to buy or sell.</p>
      )}

      <div className="hd-tabs hd-tabs-sm" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'holdings'} className={tab === 'holdings' ? 'on' : ''}
          onClick={() => setTab('holdings')}>Holdings ({rows.length})</button>
        <button type="button" role="tab" aria-selected={tab === 'intraday'} className={tab === 'intraday' ? 'on' : ''}
          onClick={() => setTab('intraday')}>Intraday ({paper.shorts.length})</button>
      </div>
      {tab === 'intraday' ? (
        <IntradayPositions compact prices={livePrices} />
      ) : (
        <>
      {rows.length === 0 ? (
        <p className="ms-note">No holdings yet.</p>
      ) : (
        <ul className="tp-hold">
          {rows.map((r) => (
            <li key={r.code}>
              <div><b>{r.name}</b><small>{r.qty} @ {inr(r.avg)}</small></div>
              <div className="tp-pl">
                <span>{r.ltp != null ? inr(r.ltp) : '…'}</span>
                <small className={r.pnl != null ? cls(r.pnl) : ''}>{r.pnl != null ? inr(r.pnl) : '…'}</small>
              </div>
            </li>
          ))}
        </ul>
      )}

          {rows.length > 0 && (
            <dl className="tp-rows tp-total">
              <div><dt>Holdings</dt><dd>{rows.length} {rows.length === 1 ? 'stock' : 'stocks'}</dd></div>
              <div><dt>Invested value</dt><dd>{inr(invested)}</dd></div>
              <div><dt>Current value</dt><dd>{inr(current)}</dd></div>
              <div><dt>1D returns</dt>
                <dd className={cls(day)}>{signed(day)} ({pct(dayBase ? (day / dayBase) * 100 : 0)})</dd></div>
              <div><dt>Total returns</dt>
                <dd className={cls(total)}>{signed(total)} ({pct(invested ? (total / invested) * 100 : 0)})</dd></div>
              {priced < rows.length && <div className="tp-wait"><dt>Prices loading</dt><dd>{priced}/{rows.length}</dd></div>}
            </dl>
          )}
        </>
      )}

      <a className="tp-link" href="/dashboard">Open dashboard · full history →</a>
    </div>
  );
}
