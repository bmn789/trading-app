import type { ReactNode } from 'react';

export type StrategyTab = 'future-diff' | 'free-float';
const TABS: { id: StrategyTab; label: string; href: string }[] = [
  { id: 'future-diff', label: 'Future diff', href: '/strategies/future-diff' },
  { id: 'free-float', label: 'Free float', href: '/strategies/free-float' },
];

/** Shared page shell of every /strategies/* route: heading + the tab links. */
export default function StrategyLayout({ active, children }: { active: StrategyTab; children: ReactNode }) {
  return (
    <main className="dash">
      <div className="dash-head">
        <div>
          <h1>Strategies</h1>
          <p>Pick a stock and work out what to do with it.</p>
        </div>
      </div>

      <nav className="seg st-tabs" aria-label="Strategies">
        {TABS.map((t) => (
          <a key={t.id} href={t.href} className={active === t.id ? 'on' : ''} aria-current={active === t.id ? 'page' : undefined}>{t.label}</a>
        ))}
      </nav>

      {children}
    </main>
  );
}
