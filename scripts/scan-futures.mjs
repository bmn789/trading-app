/**
 * Scans every stock / index that has futures and saves how far each futures contract trades from its spot price.
 *
 *   npm run scan:futures                      -> src/data/futures_scan.csv
 *   npm run scan:futures -- --limit 5         only the first 5 tickers (quick test)
 *   npm run scan:futures -- --output out.csv  write somewhere else
 *   add --insecure to skip TLS verification (corporate proxy, same opt-in as scrip:csv)
 *
 * Input:  src/data/scrip_codes.csv   ("CUPID 23 Feb 2027 FUT,NFO_59223" rows + the stock rows "Name (TICKER),NSE_1")
 * Prices: INDstocks GET /market/quotes/ltp?scrip-codes=A,B,...   (needs INDTOKEN, read from .env by the npm script)
 * Output: ticker,stock_name,spot_code,fut_code,expiry,spot,fut_price,diff,diff_pct,days_left,annualised_pct,scanned_at
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { futureDiff, futuresOf, tickerOf } from '../src/lib/strategies.ts';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };
const flag = (name) => process.argv.includes(name);
const OUT = arg('--output') ?? root('src/data/futures_scan.csv');
const LIMIT = arg('--limit') ? Number(arg('--limit')) : Infinity;
const CHUNK = 100; // scrip codes per quotes request
const DELAY_MS = 1000; // pause between requests: the API answers 429 when called too fast
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (flag('--insecure')) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  console.warn('WARNING: --insecure, TLS certificates are not being verified.');
}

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
const field = (s) => (/[",\r\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
const round = (n, d = 2) => Number(n.toFixed(d));

async function ltp(codes) {
  const token = process.env.INDTOKEN;
  if (!token) throw new Error('INDTOKEN is not set. Run "npm run scan:futures" (reads .env).');
  const out = {};
  for (let i = 0; i < codes.length; i += CHUNK) {
    const chunk = codes.slice(i, i + CHUNK);
    let res;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(`https://api.indstocks.com/market/quotes/ltp?scrip-codes=${chunk.join(',')}`, { headers: { Authorization: token } });
      } catch (err) {
        const code = String(err?.cause?.code ?? '');
        if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) {
          throw new Error(`TLS certificate not trusted (${code}); behind a corporate proxy add --insecure or set NODE_EXTRA_CA_CERTS.`);
        }
        throw err;
      }
      if (res.status !== 429 || attempt >= 5) break;
      await sleep(2000 * (attempt + 1)); // rate limited: back off and retry the same chunk
    }
    if (!res.ok) throw new Error(`INDstocks quotes returned ${res.status} ${res.statusText}`);
    await sleep(DELAY_MS);
    const body = await res.json();
    for (const [code, q] of Object.entries(body?.data ?? {})) {
      const p = Number(q?.live_price);
      if (p > 0) out[code] = p;
    }
    process.stdout.write(`\rPrices: ${Math.min(i + CHUNK, codes.length)} / ${codes.length}`);
  }
  process.stdout.write('\n');
  return out;
}

try {
  const all = parseCsv(readFileSync(root('src/data/scrip_codes.csv'), 'utf8')).slice(1).map(([name, code]) => ({ name, code }));
  // spot per ticker: NSE equities + the two indices (BSE-only companies have no NSE futures)
  const spots = new Map();
  for (const s of all) {
    if (!/^(NSE_\d+)$/.test(s.code) || / (FUT|CE|PE)$/.test(s.name)) continue;
    const t = tickerOf(s);
    if (t && !spots.has(t)) spots.set(t, s);
  }
  const now = Date.now();
  const tickers = [...new Set(all.filter((s) => s.code.startsWith('NFO_') && s.name.endsWith(' FUT')).map((s) => s.name.split(' ')[0]))]
    .filter((t) => spots.has(t)).sort().slice(0, LIMIT);
  const pairs = tickers.flatMap((t) => futuresOf(t, all, now).map((f) => ({ ticker: t, spot: spots.get(t), fut: f })));
  console.log(`${tickers.length} tickers, ${pairs.length} live futures contracts`);
  if (!pairs.length) throw new Error('No futures contracts found in src/data/scrip_codes.csv (run "npm run scrip:csv" first).');

  const prices = await ltp([...new Set(pairs.flatMap((p) => [p.spot.code, p.fut.code]))]);
  const scannedAt = new Date().toISOString();
  const rows = [];
  let skipped = 0;
  const unpriced = new Set(); // INDstocks has no quote / candle for the Nifty index codes, so NIFTY / BANKNIFTY land here
  for (const p of pairs) {
    const spot = prices[p.spot.code], fp = prices[p.fut.code];
    if (!(spot > 0) || !(fp > 0)) { skipped++; unpriced.add(!(spot > 0) ? `${p.ticker} (no spot price)` : p.ticker); continue; }
    const d = futureDiff(spot, fp, p.fut.expiry, now);
    rows.push([
      p.ticker, p.spot.name, p.spot.code, p.fut.code, new Date(p.fut.expiry).toISOString().slice(0, 10),
      spot, fp, round(d.diff), round(d.diffPct), round(d.daysLeft), round(d.annualPct), scannedAt,
    ]);
  }
  if (!rows.length) throw new Error('No prices came back, nothing written.');
  const head = 'ticker,stock_name,spot_code,fut_code,expiry,spot,fut_price,diff,diff_pct,days_left,annualised_pct,scanned_at';
  writeFileSync(OUT, [head, ...rows.map((r) => r.map(field).join(','))].join('\r\n') + '\r\n');
  console.log(`Wrote ${rows.length} contracts to ${OUT}${skipped ? ` (${skipped} skipped, no price: ${[...unpriced].join(', ')})` : ''}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
