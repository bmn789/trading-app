import { useState } from 'react';
import StockSearch, { type Stock } from '../StockSearch';

/** The "Stock" search button + its modal. */
export default function StockPicker({ stock, onSelect }: { stock: Stock | null; onSelect: (s: Stock) => void }) {
  const [searchOpen, setSearchOpen] = useState(false);
  return (
    <>
      <div className="st-pick">
        <span className="st-lbl">Stock</span>
        <button type="button" className="search-btn" onClick={() => setSearchOpen(true)}>
          <span aria-hidden>🔍</span> {stock ? stock.name : 'Search stock'}
          {stock && <small>{stock.code}</small>}
        </button>
      </div>
      <StockSearch open={searchOpen} onClose={() => setSearchOpen(false)}
        onSelect={(s) => { onSelect(s); setSearchOpen(false); }} />
    </>
  );
}
