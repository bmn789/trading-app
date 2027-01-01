import { ICONS, MenuItem, Switch } from './MenuItem';
import { NumField } from './IndicatorModals';
import type { MaAutoSettings } from '../lib/chartValidate';

// `pnl` = profit / loss booked by the order this status describes (colours the line green / red).
export type MaStatus = { kind: 'ok' | 'err' | 'info'; text: string; pnl?: number } | null;

const inr = (n: number) => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${inr(n)}`;
const tone = (n: number) => (n > 0 ? 'var(--up)' : n < 0 ? 'var(--down)' : undefined);

const MODES: { id: MaAutoSettings['mode']; label: string }[] = [
  { id: 'both', label: 'Both' },
  { id: 'buy', label: 'Buy only' },
  { id: 'sell', label: 'Sell only' },
];
const PRODUCTS: { id: MaAutoSettings['product']; label: string; tip: string }[] = [
  { id: 'delivery', label: 'Delivery', tip: 'Buy signal buys · sell signal sells shares you hold' },
  { id: 'intraday', label: 'Intraday', tip: 'No holding needed: a buy signal buys, a sell signal sells. A signal against an open intraday position closes it. Squared off at 3:20 PM' },
];

const ENTRIES: { exitOnly: boolean; label: string; tip: string }[] = [
  { exitOnly: false, label: 'Auto entry + exit', tip: 'MA Auto places both the entry and the exit orders' },
  { exitOnly: true, label: 'Exit only', tip: 'You enter yourself; MA Auto only closes a position you pick' },
];

/** An open order (order id) in the charted stock that Exit-only mode can close. */
export type ExitItem = { oid: string; kind: 'delivery' | 'intraday'; long?: boolean; label: string; qty: number; entry: number };

/** Unrealised profit / loss of an open position at `price`: a delivery holding or intraday buy gains when the price rises, an intraday sell when it falls. */
export const openPnl = (i: ExitItem, price: number) => ((i.kind === 'delivery' ? i.long !== false : i.long) ? price - i.entry : i.entry - price) * i.qty;

/**
 * "MA Auto" row for the Signals tab. The first switch draws the fast / slow moving averages and marks their
 * crossovers; the second switch ("Start virtual trade") also places virtual orders on every new crossover.
 * The settings sit inline under the switches, like the other signals' controls.
 */
export default function MaAutoPanel({
  settings,
  onChange,
  on,
  onToggle,
  trading,
  onTrading,
  status,
  items,
  exitOid,
  onExitOid,
  price,
}: {
  settings: MaAutoSettings;
  onChange: (patch: Partial<MaAutoSettings>) => void;
  on: boolean;
  onToggle: () => void;
  trading: boolean;
  onTrading: () => void;
  status: MaStatus;
  items: ExitItem[]; // open orders in the charted stock
  exitOid: string | null; // order id picked for auto exit
  onExitOid: (oid: string | null) => void;
  price: number | null; // latest price of the charted stock
}) {
  const invalid = settings.fast >= settings.slow;
  const exit = settings.exitOnly;
  const pickedItem = exit ? items.find((i) => i.oid === exitOid) : undefined;
  const picked = !!pickedItem;
  const pnl = pickedItem && price != null ? openPnl(pickedItem, price) : null;
  const pnlPct = pickedItem && pnl != null && pickedItem.entry * pickedItem.qty > 0 ? (pnl / (pickedItem.entry * pickedItem.qty)) * 100 : null;
  const blocked = invalid || (exit && !picked);
  return (
    <>
      <MenuItem icon={ICONS.signals} label="MA Auto" hint="Show fast / slow MA lines and their crossovers"
        role="switch" active={on} trailing={<Switch on={on} />} onClick={onToggle} />
      {on && (
      <div className="mi-sub ma-set">
        <div className="ma-grid">
          <label>Fast MA
            <NumField value={settings.fast} min={1} max={1000} onChange={(fast) => onChange({ fast: Math.floor(fast) })} />
          </label>
          <label>Slow MA
            <NumField value={settings.slow} min={1} max={1000} onChange={(slow) => onChange({ slow: Math.floor(slow) })} />
          </label>
          <label>Type
            <select value={settings.kind} onChange={(e) => onChange({ kind: e.target.value as MaAutoSettings['kind'] })}>
              <option value="sma">SMA</option>
              <option value="ema">EMA</option>
            </select>
          </label>
          {!exit && (
            <label>Shares
              <NumField value={settings.qty} min={1} max={100000} onChange={(qty) => onChange({ qty: Math.floor(qty) })} />
            </label>
          )}
        </div>
        <div className="tp-seg ma-seg ma-seg2" role="radiogroup" aria-label="Entry">
          {ENTRIES.map((e) => (
            <button key={String(e.exitOnly)} type="button" role="radio" aria-checked={exit === e.exitOnly} title={e.tip}
              className={exit === e.exitOnly ? 'on' : ''} onClick={() => onChange({ exitOnly: e.exitOnly })}>{e.label}</button>
          ))}
        </div>
        <label className="ma-reverse" title="Trade against the crossover: sell on a buy signal, buy on a sell signal"
          style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={settings.reverse} onChange={(e) => onChange({ reverse: e.target.checked })} />
          Reverse (sell on buy signal, buy on sell signal)
        </label>
        {exit ? (
          <>
            <label className="ma-sell" title="Pick an open order of this stock by its order id. MA Auto closes all of it on the opposite crossover">Exit order
              <select value={picked ? exitOid ?? '' : ''} onChange={(e) => onExitOid(e.target.value || null)}>
                <option value="">{items.length ? 'Select an order…' : 'No open order in this stock'}</option>
                {items.map((i) => <option key={i.oid} value={i.oid}>{i.label}</option>)}
              </select>
            </label>
            {pickedItem && (
              <dl className="ma-pos">
                <div><dt>Order</dt><dd>#{pickedItem.oid}</dd></div>
                <div><dt>Entry</dt><dd>{inr(pickedItem.entry)} × {pickedItem.qty}</dd></div>
                <div><dt>Price now</dt><dd>{price != null ? inr(price) : '…'}</dd></div>
                <div><dt>P&amp;L if exited now</dt>
                  <dd style={{ color: pnl != null ? tone(pnl) : undefined }}>
                    {pnl != null ? `${signed(pnl)}${pnlPct != null ? ` (${pnlPct > 0 ? '+' : ''}${pnlPct.toFixed(2)}%)` : ''}` : '…'}
                  </dd></div>
              </dl>
            )}
            <div className="ma-status">Delivery and intraday buys are sold on a sell signal · intraday sells are bought back on a buy signal{settings.reverse ? ' (reversed: signals are flipped)' : ''}. You enter yourself (Trade tab).</div>
          </>
        ) : (
          <>
            <div className="tp-seg ma-seg" role="radiogroup" aria-label="Trade direction">
              {MODES.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={settings.mode === m.id}
                  className={settings.mode === m.id ? 'on' : ''} onClick={() => onChange({ mode: m.id })}>{m.label}</button>
              ))}
            </div>
            <div className="tp-seg ma-seg ma-seg2" role="radiogroup" aria-label="Product">
              {PRODUCTS.map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={settings.product === p.id} title={p.tip}
                  className={settings.product === p.id ? 'on' : ''} onClick={() => onChange({ product: p.id })}>{p.label}</button>
              ))}
            </div>
          </>
        )}
        <button type="button" role="switch" aria-checked={trading} className={`ma-trade${trading ? ' on' : ''}`}
          disabled={!trading && blocked} onClick={onTrading}
          title={!trading && invalid ? 'Fast MA must be smaller than slow MA' : !trading && exit && !picked ? 'Pick an order to exit first' : undefined}>
          <span>Start virtual trade<small>{exit ? 'Auto exit on the opposite crossover' : 'Auto Buy / Sell on each new crossover'}</small></span>
          <Switch on={trading} />
        </button>
        <div className={`ma-status${invalid || status?.kind === 'err' || (status?.pnl ?? 0) < 0 ? ' err' : status?.kind === 'ok' ? ' ok' : ''}`}>
          {invalid
            ? 'Fast MA must be smaller than slow MA'
            : status?.text ?? (trading ? 'Waiting for the next crossover…' : 'Virtual trading is off')}
        </div>
      </div>
      )}
    </>
  );
}
