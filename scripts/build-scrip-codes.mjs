/**
 * Builds src/data/scrip_codes.csv: the one file the stock search loads. It holds
 *   1. every equity on NSE + BSE, with its ticker             e.g.  One 97 Communications Ltd (PAYTM),NSE_6705
 *      (type ES, plus real companies filed under "Other", e.g. Groww). Extra brand names come from scripts/scrip-aliases.json
 *   2. the NIFTY 50 and NIFTY BANK indices                    e.g.  Nifty 50,<scrip code>
 *   3. every NIFTY + BANKNIFTY + single-stock option contract e.g.  NIFTY 29 Dec 2026 24500 CE,NFO_51011
 *                                                                   CUPID 25 Jan 2027 410 PE,NFO_93515
 *      plus their futures (NIFTY / BANKNIFTY / every stock)       e.g.  CUPID 23 Feb 2027 FUT,NFO_59223
 * Format: stock_name,scrip_code
 *
 *   npm run scrip:csv
 *       stocks  <- scrip_master.csv in the project root (or, if missing, INDstocks source=equity)
 *       indices <- INDstocks GET /market/instruments?source=index
 *       options <- INDstocks GET /market/instruments?source=fno   (both need INDTOKEN, read from .env)
 *   npm run scrip:csv -- --stocks master.csv --index index.csv --fno fno.csv   use files you already downloaded
 *   npm run scrip:csv -- --stocks-only                         skip indices + options (no INDTOKEN needed)
 *   add --no-stock-options to leave out the stock options + futures and keep only NIFTY / BANKNIFTY
 *   add --output <file> to write somewhere else (e.g. to try it out)
 *   behind a TLS-intercepting proxy ("self-signed certificate in certificate chain"): the npm script already
 *   trusts the OS certificate store (--use-system-ca); otherwise set NODE_EXTRA_CA_CERTS, or add --insecure.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };
const flag = (name) => process.argv.includes(name);
const OUT = arg('--output') ?? root('src/data/scrip_codes.csv');
// Opt-in only: skips TLS verification for this run (the app's dev server does the same behind the corporate proxy).
if (flag('--insecure')) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  console.warn('WARNING: --insecure, TLS certificates are not being verified.');
}
const UNDERLYINGS = ['NIFTY', 'BANKNIFTY']; // index options: exact match, FINNIFTY, MIDCPNIFTY, NIFTYNXT50 are not wanted
const STOCK_OPTIONS = !flag('--no-stock-options'); // single-stock options (instrument OPTSTK), ~72k contracts

// Stops the run after a message was printed. Thrown (not process.exit) so open network handles close cleanly on Windows.
class Quit extends Error {}

// ── helpers ────────────────────────────────────────────────────────────────────────────────────
// Minimal CSV parser (quoted fields, "" escapes, CRLF).
function parseCsv(text) {
  const rows = [];
  let row = [], cur = '', q = false;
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
const field = (s) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

async function download(source) {
  const token = process.env.INDTOKEN;
  if (!token) throw new Error(`INDTOKEN is not set. Run "npm run scrip:csv" (reads .env), or pass local files with --stocks / --fno, or use --stocks-only.`);
  let res;
  try {
    res = await fetch(`https://api.indstocks.com/market/instruments?source=${source}`, { headers: { Authorization: token } });
  } catch (err) {
    const code = String(err?.cause?.code ?? '');
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) {
      throw new Error(`TLS certificate not trusted (${code}), usually a corporate proxy re-signing HTTPS traffic.\n` +
        '  Fix: install the proxy CA in the OS certificate store (the npm script already trusts it via --use-system-ca),\n' +
        '  or point NODE_EXTRA_CA_CERTS at the CA file. Last resort, same as the dev server: add --insecure (skips verification).');
    }
    throw err;
  }
  if (!res.ok) throw new Error(`INDstocks (source=${source}) returned ${res.status} ${res.statusText}`);
  return res.text();
}

const headerIndex = (head) => (...res) => head.findIndex((h) => res.some((r) => r.test(h)));
const showHead = (rows) => console.error(`Columns: ${rows[0].join(', ')}\nFirst row: ${(rows[1] ?? []).join(', ')}`);

// ── 1. stocks ──────────────────────────────────────────────────────────────────────────────────
async function buildStocks() {
  const file = arg('--stocks') ?? (existsSync(root('scrip_master.csv')) ? root('scrip_master.csv') : undefined);
  console.log(file ? `Stocks from ${file}` : 'Stocks from INDstocks (source=equity)');
  const rows = parseCsv(file ? readFileSync(file, 'utf8') : await download('equity'));
  const head = rows[0].map((h) => h.trim());
  const ix = (n) => head.indexOf(n);
  const [iEx, iId, iName, iType] = ['EXCH', 'SECURITY_ID', 'SYMBOL_NAME', 'SEM_EXCH_INSTRUMENT_TYPE'].map(ix);
  if ([iEx, iId, iName, iType].some((i) => i < 0)) {
    console.error('The stocks file needs the columns EXCH, SECURITY_ID, SYMBOL_NAME, SEM_EXCH_INSTRUMENT_TYPE.');
    showHead(rows);
    throw new Quit();
  }
  const [iSym, iIsin, iSector] = ['TRADING_SYMBOL', 'ISIN', 'SECTOR'].map(ix);
  const aliases = loadAliases();
  // Equities are type ES. Some real listed companies (Groww, BEML, SME stocks) are filed under "Other" next to
  // bonds, ETFs and funds: those are told apart by an INE… ISIN (companies; INF… are funds) and a real sector
  // (bonds are "Miscellaneous", ETFs "ETF").
  const isEquity = (r) => r[iType] === 'ES' ||
    (r[iType] === 'Other' && iIsin >= 0 && /^INE/.test(r[iIsin] ?? '') && iSector >= 0 && !['', 'Miscellaneous', 'ETF'].includes((r[iSector] ?? '').trim()));
  // A company listed on both exchanges shares one ISIN: keep only one row per ISIN, NSE first, BSE only when the
  // company is not on NSE. Rows without an ISIN can't be matched up, so they are all kept.
  const equities = rows.slice(1).filter((r) => isEquity(r) && r[iName] && r[iId]);
  const byIsin = new Map();
  const unique = [];
  for (const r of equities) {
    const isin = iIsin >= 0 ? (r[iIsin] ?? '').trim().toUpperCase() : '';
    if (!isin) { unique.push(r); continue; }
    const prev = byIsin.get(isin);
    if (!prev) byIsin.set(isin, r);
    else if (r[iEx].trim() === 'NSE' && prev[iEx].trim() !== 'NSE') byIsin.set(isin, r);
  }
  unique.push(...byIsin.values());
  console.log(`Stocks: ${equities.length} equity rows -> ${unique.length} after dropping ${equities.length - unique.length} BSE/NSE duplicates (NSE kept)`);
  const lines = unique
    .map((r) => ({
      name: r[iName].trim(),
      sym: iSym >= 0 ? (r[iSym] ?? '').trim() : '', // the exchange ticker, e.g. PAYTM, GROWW
      code: `${r[iEx].trim()}_${r[iId].trim()}`,
    }))
    .sort((a, b) => { const x = a.name.toLowerCase(), y = b.name.toLowerCase(); return x < y ? -1 : x > y ? 1 : a.code < b.code ? -1 : a.code > b.code ? 1 : 0; });
  // "One 97 Communications Ltd (PAYTM)" / "Eternal Ltd (ETERNAL, Zomato)": the search matches the ticker and aliases too.
  const label = (s) => {
    const extra = [s.sym, ...(aliases[s.sym.toUpperCase()] ?? [])].filter(Boolean);
    return extra.length ? `${s.name} (${extra.join(', ')})` : s.name;
  };
  return lines.map((s) => `${field(label(s))},${field(s.code)}`);
}

/** scripts/scrip-aliases.json: { "ETERNAL": ["Zomato"] }, extra search names for a ticker (brand names that differ from the company name). */
function loadAliases() {
  const file = root('scripts/scrip-aliases.json');
  if (!existsSync(file)) return {};
  const map = JSON.parse(readFileSync(file, 'utf8'));
  return Object.fromEntries(Object.entries(map).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k.toUpperCase(), [v].flat()]));
}

// ── 2. NIFTY 50 / NIFTY BANK indices ───────────────────────────────────────────────────────────
const INDEX_NAMES = { NIFTY50: 'Nifty 50', NIFTY: 'Nifty 50', NIFTYBANK: 'Nifty Bank', BANKNIFTY: 'Nifty Bank' };

async function buildIndices() {
  const file = arg('--index');
  console.log(file ? `Indices from ${file}` : 'Indices from INDstocks (source=index)');
  const rows = parseCsv(file ? readFileSync(file, 'utf8') : await download('index'));
  if (rows.length < 2) throw new Error('The index instrument file is empty.');
  const head = rows[0].map((h) => h.trim());
  const find = headerIndex(head);
  const col = {
    id: find(/^(security_?id|scrip_?code|instrument_?token|exchange_?token|token|scrip_?token)$/i),
    exch: find(/^(exch|exchange|exch_?id)$/i),
    names: [],
  };
  // The index file's headers don't match its data (the name sits under "SEGMENT"), so look for the name in
  // every column that is not the id / exchange, preferring columns that are named like a name.
  const nameLike = (h) => /name|symbol/i.test(h);
  col.names = head.map((h, i) => i).filter((i) => i !== col.id && i !== col.exch)
    .sort((a, b) => Number(nameLike(head[b])) - Number(nameLike(head[a])));
  if (col.id < 0 || !col.names.length) {
    console.error('Could not recognise the columns of the index file (need an id column and a column with the index name).');
    showHead(rows);
    throw new Quit();
  }
  const found = new Map(); // label -> code (first match wins)
  for (const r of rows.slice(1)) {
    const id = (r[col.id] ?? '').trim();
    if (!id) continue;
    for (const i of col.names) {
      const label = INDEX_NAMES[(r[i] ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')];
      if (!label) continue;
      const exch = col.exch >= 0 ? (r[col.exch] ?? '').trim().toUpperCase() : '';
      if (exch && exch !== 'NSE') break; // BSE has its own Sensex-family indices
      if (!found.has(label)) found.set(label, /^[A-Za-z]+_\d+$/.test(id) ? id : `NSE_${id}`);
      break;
    }
  }
  if (!found.size) {
    console.error('NIFTY 50 / NIFTY BANK were not found in the index file.');
    showHead(rows);
    throw new Quit();
  }
  return ['Nifty 50', 'Nifty Bank'].filter((n) => found.has(n)).map((n) => `${n},${found.get(n)}`);
}

// ── 3. NIFTY / BANKNIFTY options ───────────────────────────────────────────────────────────────
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Expiry -> { iso, label }. Accepts ISO / dd-mm-yyyy / "30 Dec 2026" / epoch seconds or ms. */
function parseExpiry(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let y, m, day;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(s);
  if (/^\d{9,13}$/.test(s)) {
    // epoch seconds / ms: take the calendar date in IST
    const t = new Date((s.length <= 10 ? Number(s) * 1000 : Number(s)) + 330 * 60000);
    [y, m, day] = [t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()];
  } else if (iso) [y, m, day] = [+iso[1], +iso[2] - 1, +iso[3]];
  else if (dmy) [y, m, day] = [+dmy[3], +dmy[2] - 1, +dmy[1]];
  else {
    const t = new Date(s); // e.g. "30 Dec 2026": read back in local time, the same zone it was parsed in
    if (Number.isNaN(t.getTime())) return null;
    [y, m, day] = [t.getFullYear(), t.getMonth(), t.getDate()];
  }
  return { iso: `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`, label: `${String(day).padStart(2, '0')} ${MONTHS[m]} ${y}` };
}
const cleanStrike = (v) => {
  const n = Number(String(v).trim());
  return Number.isFinite(n) ? String(n) : String(v).trim();
};

async function buildOptions() {
  const file = arg('--fno');
  console.log(file ? `Options from ${file}` : 'Options from INDstocks (source=fno)');
  const rows = parseCsv(file ? readFileSync(file, 'utf8') : await download('fno'));
  if (rows.length < 2) throw new Error('The F&O instrument file is empty.');
  const head = rows[0].map((h) => h.trim());
  const find = headerIndex(head);
  const col = {
    id: find(/^(security_?id|scrip_?code|instrument_?token|exchange_?token|token|scrip_?token)$/i),
    exch: find(/^(exch|exchange|exch_?id|segment_?name)$/i),
    under: find(/underlying.*(name|symbol)|^underlying$/i),
    tsym: find(/^trading_?symbol$/i),
    symName: find(/^symbol_?name$/i),
    instr: find(/^instrument_?name$/i), // OPTIDX / OPTSTK / FUTIDX / FUTSTK
    expiry: find(/expiry/i),
    strike: find(/strike/i),
    opt: find(/^(sem_)?option_?type$|^opt(ion)?_?type$/i),
  };
  if (col.id < 0 || col.expiry < 0 || col.strike < 0 || (col.under < 0 && col.tsym < 0 && col.symName < 0)) {
    console.error('Could not recognise the columns of the F&O file (need id, expiry, strike and an underlying/symbol).');
    showHead(rows);
    throw new Quit();
  }
  const out = [];
  for (const r of rows.slice(1)) {
    const get = (i) => (i >= 0 ? (r[i] ?? '').trim() : '');
    const tsym = get(col.tsym);
    // Stock options: the underlying column holds the company name ("CUPID LIMITED"), so take the ticker from the
    // trading symbol "CUPID-Jan2027-410-PE" (tickers can contain "-" or "&": BAJAJ-AUTO, M&M).
    // Futures ("CUPID-Feb2027-FUT") come as FUTSTK / FUTIDX with option type "XX" and a strike of -0.01.
    const instr = get(col.instr).toUpperCase();
    const isStock = instr === 'OPTSTK' || instr === 'FUTSTK';
    const isFut = instr.startsWith('FUT') || /-FUT$/i.test(tsym);
    const ticker = tsym.replace(/-[A-Za-z]{3}\d{4}-.*$/, '');
    const under = (isStock ? ticker : get(col.under) || get(col.symName) || tsym.split('-')[0]).toUpperCase();
    if (isStock ? !(STOCK_OPTIONS && under) : !UNDERLYINGS.includes(under)) continue;
    let kind = get(col.opt).toUpperCase();
    if (isFut) kind = 'FUT';
    else if (kind !== 'CE' && kind !== 'PE') {
      const m = /(CE|PE)$/i.exec(tsym) ?? /(CE|PE)$/i.exec(get(col.symName));
      kind = m ? m[1].toUpperCase() : '';
    }
    if (!kind) continue; // anything that is not a call / put / future
    const exch = get(col.exch).toUpperCase();
    if (exch && !/^(NSE|NFO|NSE_?FO)$/.test(exch)) continue; // BSE (SENSEX / BANKEX) contracts are not wanted
    const exp = parseExpiry(get(col.expiry));
    const strike = isFut ? '' : cleanStrike(get(col.strike)); // futures have no strike
    const id = get(col.id);
    if (!exp || !id || (!isFut && !(Number(strike) > 0))) continue;
    out.push({ under, exp, strike, kind, code: id.startsWith('NFO_') ? id : `NFO_${id}` });
  }
  if (!out.length) {
    console.error('No NIFTY / BANKNIFTY option or future rows found in the F&O file.');
    showHead(rows);
    throw new Quit();
  }
  out.sort((a, b) => a.under.localeCompare(b.under) || a.exp.iso.localeCompare(b.exp.iso) || Number(a.strike) - Number(b.strike) || a.kind.localeCompare(b.kind));
  const seen = new Set();
  const lines = [];
  for (const o of out) {
    if (seen.has(o.code)) continue;
    seen.add(o.code);
    lines.push(`${o.under} ${o.exp.label} ${o.kind === 'FUT' ? '' : `${o.strike} `}${o.kind},${o.code}`);
  }
  return lines;
}

// ── write ──────────────────────────────────────────────────────────────────────────────────────
// Everything is fetched / parsed before anything is written, so a failure never leaves a half-written file.
try {
  const stocks = await buildStocks();
  const indices = flag('--stocks-only') ? [] : await buildIndices();
  const options = flag('--stocks-only') ? [] : await buildOptions();
  writeFileSync(OUT, ['stock_name,scrip_code', ...stocks, ...indices, ...options].join('\r\n') + '\r\n');
  console.log(`Wrote ${stocks.length} stocks + ${indices.length} indices + ${options.length} index${STOCK_OPTIONS ? ' + stock' : ''} options / futures to ${OUT}`);
} catch (err) {
  if (!(err instanceof Quit)) console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1; // not process.exit(): let open connections close first (avoids a libuv assertion on Windows)
}
