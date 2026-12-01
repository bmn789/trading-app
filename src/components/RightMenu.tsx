import { useState, type ReactNode } from 'react';
import { ICONS, MenuItem, MenuSection, Switch } from './MenuItem';
import TradePanel from './TradePanel';
import { inr, usePaper } from '../lib/paperStore';

type Tab = 'trade' | 'charts' | 'signals';
const KEY = 'rightmenu.v1';

const load = (): { open: boolean; tab: Tab } => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v.open === 'boolean' && (v.tab === 'trade' || v.tab === 'charts' || v.tab === 'signals')) return v;
  } catch { /* ignore */ }
  return { open: true, tab: 'trade' };
};

/**
 * Collapsible right-hand menu. The rail of vertical tabs is always visible; clicking a tab opens its panel,
 * clicking the active tab (or the arrow) collapses it. "Charts" holds extra panes for the chart (Gain / Loss);
 * "Signals" is an empty slot the chart fills (portal).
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
  stock: { code: string; name: string } | null;
  price: number | null;
}) {
  const paper = usePaper();
  const cash = paper.cash;
  // Dot on a tab = something inside it is switched on / in use.
  const dots: Record<Tab, boolean> = {
    charts: gainLoss || macd || levels,
    signals: signalsActive,
    trade: paper.positions.length + paper.shorts.length > 0,
  };
  const [{ open, tab }, setState] = useState(load);
  const set = (next: { open: boolean; tab: Tab }) => {
    setState(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const pick = (t: Tab) => set(open && tab === t ? { open: false, tab } : { open: true, tab: t });
  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'charts', label: 'Charts', icon: ICONS.chart },
    { id: 'signals', label: 'Signals', icon: ICONS.signals },
    { id: 'trade', label: 'Trade', icon: ICONS.gainLoss },
  ];

  return (
    <aside className="rm">
      {open && (
        <div className="rm-panel">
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
            </MenuSection>
          )}
          <div hidden={tab !== 'signals'}>
            <MenuSection title="Signals">
              <div ref={onSignalsSlot} className="rm-signals" />
            </MenuSection>
          </div>
        </div>
      )}
      <div className="rm-rail">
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
