import { useState, type ReactNode } from 'react';
import { ICONS, MenuItem, MenuSection, Switch } from './MenuItem';
import TradePanel from './TradePanel';
import { inr, usePaper } from '../lib/paperStore';

type Tab = 'trade' | 'charts' | 'signals' | 'auto';
const KEY = 'rightmenu.v1';

const load = (): { open: boolean; tab: Tab } => {
  // On phones the panel is a sheet over the chart, so start collapsed.
  const mobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v.open === 'boolean' && (v.tab === 'trade' || v.tab === 'charts' || v.tab === 'signals' || v.tab === 'auto')) return mobile ? { ...v, open: false } : v;
  } catch { /* ignore */ }
  return { open: !mobile, tab: 'trade' };
};

/**
 * Collapsible right-hand menu. The rail of vertical tabs is always visible; clicking a tab opens its panel,
 * clicking the active tab (or the arrow) collapses it. "Charts" holds extra panes for the chart (Gain / Loss);
 * "Signals" and "Auto trade" are empty slots the chart fills (portal).
 */
export default function RightMenu({
  gainLoss,
  onGainLoss,
  macd,
  onMacd,
  levels,
  onLevels,
  onSignalsSlot,
  signalsActive,
  onAutoSlot,
  autoActive,
  stock,
  price,
}: {
  gainLoss: boolean;
  onGainLoss: (on: boolean) => void;
  macd: boolean;
  onMacd: (on: boolean) => void;
  levels: boolean;
  onLevels: (on: boolean) => void;
  onSignalsSlot: (el: HTMLElement | null) => void;
  signalsActive: boolean;
  onAutoSlot: (el: HTMLElement | null) => void;
  autoActive: boolean;
  stock: { code: string; name: string } | null;
  price: number | null;
}) {
  const paper = usePaper();
  const cash = paper.cash;
  // Dot on a tab = something inside it is switched on / in use.
  const dots: Record<Tab, boolean> = {
    charts: gainLoss || macd || levels,
    signals: signalsActive,
    auto: autoActive,
    trade: paper.positions.length + paper.shorts.length > 0,
  };
  const [{ open, tab }, setState] = useState(load);
  const set = (next: { open: boolean; tab: Tab }) => {
    setState(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const [drawer, setDrawer] = useState(false); // phones: side drawer listing the tabs
  const pick = (t: Tab) => {
    setDrawer(false);
    set(open && tab === t ? { open: false, tab } : { open: true, tab: t });
  };
  const closeAll = () => {
    setDrawer(false);
    if (open) set({ open: false, tab });
  };
  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'charts', label: 'Charts', icon: ICONS.chart },
    { id: 'signals', label: 'Signals', icon: ICONS.signals },
    { id: 'auto', label: 'Auto trade', icon: ICONS.auto },
    { id: 'trade', label: 'Trade', icon: ICONS.gainLoss },
  ];

  return (
    <aside className="rm">
      <button type="button" className="rm-fab" onClick={() => setDrawer(true)} aria-label="Open menu">☰</button>
      {(drawer || open) && <div className="rm-backdrop" onClick={closeAll} />}
      {open && (
        <div className="rm-panel">
          <button type="button" className="rm-close" onClick={closeAll} aria-label="Close">✕</button>
          {tab === 'trade' && (
            <MenuSection title="Paper trade" extra={inr(cash)}>
              <TradePanel stock={stock} price={price} />
            </MenuSection>
          )}
          {tab === 'charts' && (
            <MenuSection title="Charts">
              <MenuItem icon={ICONS.gainLoss} label="Gain / Loss" hint="% change since first candle, same time axis"
                role="switch" active={gainLoss} trailing={<Switch on={gainLoss} />}
                onClick={() => onGainLoss(!gainLoss)} />
              <MenuItem icon={ICONS.macd} label="MACD" hint="12, 26, 9 - MACD line, signal, histogram"
                role="switch" active={macd} trailing={<Switch on={macd} />}
                onClick={() => onMacd(!macd)} />
              <MenuItem icon={ICONS.levels} label="Support & Resistance" hint="Current channel - strongest support + resistance (or 2 on one side)"
                role="switch" active={levels} trailing={<Switch on={levels} />}
                onClick={() => onLevels(!levels)} />
              <MenuItem icon={ICONS.dots} label="Historical data" hint="Daily % change dots for this stock - opens in a new tab"
                trailing={<span aria-hidden>↗</span>}
                onClick={() => window.open('/historical-data', '_blank', 'noopener')} />
            </MenuSection>
          )}
          <div hidden={tab !== 'signals'}>
            <MenuSection title="Signals">
              <div ref={onSignalsSlot} className="rm-signals" />
            </MenuSection>
          </div>
          <div hidden={tab !== 'auto'}>
            <MenuSection title="Auto trade">
              <div ref={onAutoSlot} className="rm-signals" />
            </MenuSection>
          </div>
        </div>
      )}
      <div className={`rm-rail${drawer ? ' drawer' : ''}`}>
        <button type="button" className="rm-drawer-close" onClick={() => setDrawer(false)} aria-label="Close menu">Menu ✕</button>
        <button type="button" className="rm-toggle" onClick={() => set({ open: !open, tab })}
          title={open ? 'Collapse menu' : 'Open menu'} aria-label={open ? 'Collapse menu' : 'Open menu'}
          aria-expanded={open}>{open ? '›' : '‹'}</button>
        {tabs.map((t) => (
          <button key={t.id} type="button" className={`rm-tab${open && tab === t.id ? ' on' : ''}`}
            onClick={() => pick(t.id)} title={t.label}>{t.icon}<span>{t.label}</span>{dots[t.id] && <i className="rm-dot" aria-label="Active" />}</button>
        ))}
        <a className="rm-tab" href="/" title="Go to dashboard">{ICONS.dashboard}<span>Dashboard</span></a>
      </div>
    </aside>
  );
}
