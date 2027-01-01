import { useEffect, useMemo, useState } from 'react';
import { filterScan, loadFuturesScan, sortScan, type ScanData, type SortKey } from '../../lib/futuresScan';
import { inr } from '../../lib/paperCore';
import { cls, n2, num, pct, sgn } from '../../lib/format';

const PAGE = 200;
const COLS: { key: SortKey; label: string }[] = [
  { key: 'ticker', label: 'Stock' },
  { key: 'expiry', label: 'Expiry' },
  { key: 'spot', label: 'Spot' },
  { key: 'futPrice', label: 'Futures' },
  { key: 'diff', label: 'Diff (₹)' },
  { key: 'diffPct', label: 'Diff %' },
  { key: 'daysLeft', label: 'Days left' },
  { key: 'annualPct', label: 'Annualised' },
];
const fmtDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${String(d.getUTCDate()).padStart(2, '0')} ${d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${d.getUTCFullYear()}`;
};
const fmtScanned = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

/** Every stock's futures, from the last `npm run scan:futures`, with filters on expiry, diff and annualised return. */
export default function FuturesScanner() {
  const [data, setData] = useState<ScanData | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => { loadFuturesScan().then(setData, (e) => setFailed(String(e?.message ?? e))); }, []);

  const [query, setQuery] = useState('');
  const [expiry, setExpiry] = useState('');
  const [diff, setDiff] = useState('');
  const [diffPct, setDiffPct] = useState('');
  const [annual, setAnnual] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'annualPct', dir: -1 });
  const [shown, setShown] = useState(PAGE);

  const expiries = useMemo(() => [...new Set((data?.rows ?? []).map((r) => r.expiry))].sort(), [data]);
  const rows = useMemo(() => {
    const f = filterScan(data?.rows ?? [], { query, expiry, diff: num(diff), diffPct: num(diffPct), annualPct: num(annual) });
    return sortScan(f, sort.key, sort.dir);
  }, [data, query, expiry, diff, diffPct, annual, sort]);

  useEffect(() => setShown(PAGE), [query, expiry, diff, diffPct, annual, sort]);

  const clear = () => { setQuery(''); setExpiry(''); setDiff(''); setDiffPct(''); setAnnual(''); };
  const sortBy = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'ticker' || key === 'expiry' ? 1 : -1 }));
  const input = (label: string, value: string, set: (v: string) => void, placeholder: string) => (
    <label>{label}
      <input type="number" step="any" inputMode="decimal" value={value} placeholder={placeholder} onChange={(e) => set(e.target.value)} />
    </label>
  );

  return (
    <section className="dash-card st-card">
      <h2>Scan all futures</h2>
      <p className="dash-empty">
        Every stock with futures, side by side. {data?.scannedAt ? <>Prices as of {fmtScanned(data.scannedAt)}; </> : null}
        run <code>npm run scan:futures</code> to refresh them.
      </p>

      {failed && <p className="msg-err st-note">Could not load the scan: {failed}</p>}
      {!data && !failed && <p className="dash-empty">Loading…</p>}
      {data && !data.rows.length && <p className="st-note">No scan data yet. Run <code>npm run scan:futures</code> and reload.</p>}

      {data && data.rows.length > 0 && (
        <>
          <div className="st-form fs-filters">
            <label>Stock
              <input type="search" value={query} placeholder="ticker or name" onChange={(e) => setQuery(e.target.value)} />
            </label>
            <label>Expiry
              <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                <option value="">All expiries</option>
                {expiries.map((x) => <option key={x} value={x}>{fmtDate(x)}</option>)}
              </select>
            </label>
            {input('Diff (₹)', diff, setDiff, 'e.g. 6')}
            {input('Diff %', diffPct, setDiffPct, 'e.g. 1')}
            {input('Annualised %', annual, setAnnual, 'e.g. 8')}
          </div>
          <p className="st-note">A number keeps contracts above +that number and below −that number (6 shows diffs over +6 and under −6).</p>
          <div className="fs-count">
            <span className="st-note">{rows.length} of {data.rows.length} contracts</span>
            <button type="button" className="btn-ghost" onClick={clear}>Clear filters</button>
          </div>

          <div className="dash-scroll">
            <table className="dash-table">
              <thead>
                <tr>
                  {COLS.map((c) => (
                    <th key={c.key} aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                      <button type="button" className="fs-sort" onClick={() => sortBy(c.key)}>
                        {c.label}{sort.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, shown).map((r) => (
                  <tr key={r.futCode}>
                    <td>
                      <a className="fs-link" href={`/symbol?scrip=${encodeURIComponent(r.futCode)}`} title={`Open ${r.ticker} ${fmtDate(r.expiry)} FUT in the terminal`}>{r.ticker}</a>
                      <small>{r.futCode}</small>
                    </td>
                    <td>{fmtDate(r.expiry)}</td>
                    <td>{inr(r.spot)}</td>
                    <td>{inr(r.futPrice)}</td>
                    <td className={cls(r.diff)}>{sgn(r.diff)}{n2(Math.abs(r.diff))}</td>
                    <td className={cls(r.diffPct)}>{pct(r.diffPct)}</td>
                    <td>{n2(r.daysLeft)}</td>
                    <td className={cls(r.annualPct)}><b>{pct(r.annualPct)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <p className="st-note">No contracts match these filters.</p>}
          {rows.length > shown && (
            <button type="button" className="btn-ghost fs-more" onClick={() => setShown((n) => n + PAGE)}>
              Show more ({rows.length - shown} left)
            </button>
          )}
          <p className="st-note">
            Same maths as the single-stock table above, from the prices of the last scan: Diff % = (futures − spot) ÷ spot,
            Annualised = Diff % × 365 ÷ days left. Days left is counted from now. Costs, margin and dividends are not included.
            NIFTY and BANKNIFTY are not scanned (the price service has no index prices).
          </p>
        </>
      )}
    </section>
  );
}
