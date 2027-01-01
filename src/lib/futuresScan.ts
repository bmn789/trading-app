import { futureDiff } from './strategies';

/** One row of src/data/futures_scan.csv (written by `npm run scan:futures`), with the diff worked out against today. */
export type ScanRow = {
  ticker: string;
  stockName: string;
  spotCode: string;
  futCode: string;
  /** ISO date, e.g. 2027-01-25 */
  expiry: string;
  spot: number;
  futPrice: number;
  diff: number;
  diffPct: number;
  daysLeft: number;
  annualPct: number;
  scannedAt: string;
};

export type ScanData = { rows: ScanRow[]; scannedAt: string };

/** Futures expire at 15:30 IST (= 10:00 UTC), same as futuresOf in strategies.ts. */
const expiryMs = (iso: string) => Date.parse(`${iso}T10:00:00Z`);

function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

/** Prices stay as scanned; days left and the annualised figure are recomputed for the current time. */
export function parseScan(text: string, now = Date.now()): ScanData {
  const rows: ScanRow[] = [];
  for (const c of splitCsv(text).slice(1)) {
    const [ticker, stockName, spotCode, futCode, expiry, spot, futPrice, , , , , scannedAt] = c;
    const s = Number(spot), f = Number(futPrice), exp = expiryMs(expiry ?? '');
    if (!ticker || !(s > 0) || !(f > 0) || Number.isNaN(exp) || exp <= now) continue; // expired since the scan
    const d = futureDiff(s, f, exp, now);
    rows.push({ ticker, stockName, spotCode, futCode, expiry, spot: s, futPrice: f, ...d, scannedAt: scannedAt ?? '' });
  }
  return { rows, scannedAt: rows[0]?.scannedAt ?? '' };
}

let cache: Promise<ScanData> | undefined;
/** Lazy: the CSV is its own chunk, loaded the first time the scanner is shown. */
export function loadFuturesScan(): Promise<ScanData> {
  cache ??= import('../data/futures_scan.csv?raw').then((m) => parseScan(m.default));
  return cache;
}

export type ScanFilters = {
  /** ticker or company name, case-insensitive; '' = all */
  query: string;
  /** ISO expiry date; '' = all */
  expiry: string;
  /** NaN = no filter. Entering 6 keeps everything above +6 and below -6 (|value| > 6). */
  diff: number;
  diffPct: number;
  annualPct: number;
};

export type SortKey = 'ticker' | 'expiry' | 'spot' | 'futPrice' | 'diff' | 'diffPct' | 'daysLeft' | 'annualPct';

/** No limit entered, or the value is beyond +limit or -limit. */
const beyond = (v: number, limit: number) => Number.isNaN(limit) || Math.abs(v) > Math.abs(limit);

export function filterScan(rows: ScanRow[], f: ScanFilters): ScanRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) =>
    (!q || r.ticker.toLowerCase().includes(q) || r.stockName.toLowerCase().includes(q)) &&
    (!f.expiry || r.expiry === f.expiry) &&
    beyond(r.diff, f.diff) &&
    beyond(r.diffPct, f.diffPct) &&
    beyond(r.annualPct, f.annualPct));
}

export function sortScan(rows: ScanRow[], key: SortKey, dir: 1 | -1): ScanRow[] {
  return [...rows].sort((a, b) => {
    const x = a[key], y = b[key];
    const c = typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y) : (x as number) - (y as number);
    return (c || a.ticker.localeCompare(b.ticker) || a.expiry.localeCompare(b.expiry)) * (c ? dir : 1);
  });
}
