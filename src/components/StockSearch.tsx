import { useEffect, useMemo, useRef, useState } from 'react';

export type Stock = { name: string; code: string };

const MAX_RESULTS = 100;

// Minimal CSV line parser (handles "quoted, names" and "" escapes).
function parseLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

let cache: Promise<Stock[]> | null = null;
const parseCsv = (raw: string): Stock[] =>
  raw
    .split(/\r?\n/)
    .slice(1)
    .filter(Boolean)
    .map((l) => {
      const [name, code] = parseLine(l);
      return { name, code };
    });

/**
 * Loads src/data/scrip_codes.csv (stocks + NIFTY / BANKNIFTY options, built by `npm run scrip:csv`)
 * lazily: separate chunk, only when the modal first opens.
 */
export function loadStocks(): Promise<Stock[]> {
  cache ??= import('../data/scrip_codes.csv?raw').then((m) => parseCsv(m.default));
  return cache;
}

export default function StockSearch({
  open,
  onClose,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (s: Stock) => void;
}) {
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    loadStocks().then(setStocks);
    setQuery('');
    setActive(0);
    setTimeout(() => input.current?.focus(), 0);
  }, [open]);

  const results = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return stocks.slice(0, MAX_RESULTS);
    const hits: { s: Stock; rank: number }[] = [];
    for (const s of stocks) {
      const hay = `${s.name} ${s.code}`.toLowerCase();
      if (!terms.every((t) => hay.includes(t))) continue;
      // prefix matches on the name first, then the rest alphabetically (stocks is already sorted)
      hits.push({ s, rank: s.name.toLowerCase().startsWith(terms[0]) ? 0 : 1 });
      if (hits.length > 5000) break;
    }
    hits.sort((a, b) => a.rank - b.rank);
    return hits.slice(0, MAX_RESULTS).map((h) => h.s);
  }, [stocks, query]);

  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    (list.current?.children[active] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && results[active]) onSelect(results[active]);
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Search stocks"
        onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <input ref={input} className="modal-input" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by company name or scrip code…" spellCheck={false} />
        <ul className="modal-list" ref={list}>
          {!stocks.length && <li className="modal-note">Loading…</li>}
          {stocks.length > 0 && !results.length && <li className="modal-note">No matches</li>}
          {results.map((s, i) => (
            <li key={s.code} className={i === active ? 'active' : ''}
              onMouseEnter={() => setActive(i)} onClick={() => onSelect(s)}>
              <span className="nm">{s.name}</span>
              <span className="tag">{s.code.split('_')[0]}</span>
              <span className="cd">{s.code}</span>
            </li>
          ))}
        </ul>
        <div className="modal-foot">↑↓ to navigate · Enter to select · Esc to close</div>
      </div>
    </div>
  );
}
