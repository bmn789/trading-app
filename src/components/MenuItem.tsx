import type { ReactNode } from 'react';

// One small icon set so every menu entry looks the same (stroke icons, inherit text colour).
const svg = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);
export const ICONS = {
  chart: svg(<><path d="M6 4v3M6 15v3M10 8v2M10 16v2M14 5v4M14 13v5M18 6v3M18 14v4" /><rect x="4.5" y="7" width="3" height="8" rx=".5" /><rect x="12.5" y="9" width="3" height="4" rx=".5" /></>),
  gainLoss: svg(<><path d="M3 17l5-5 4 3 8-9" /><path d="M15 6h5v5" /></>),
  signals: svg(<path d="M3 12h4l2.5-6 4 12 2.5-6H21" />),
  macd: svg(<><path d="M5 14v4M9 11v7M13 15v3M17 8v10M21 12v6" /><path d="M3 10c3-6 6 2 9-1s6-4 9 0" /></>),
  levels: svg(<><path d="M3 7h18M3 17h18" strokeDasharray="3 3" /><path d="M12 9v6M9.5 11.5L12 9l2.5 2.5" /></>),
  dashboard: svg(<><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="4" rx="1" /><rect x="13" y="10" width="7" height="10" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /></>),
  dots: svg(<><path d="M3 12h18" /><path d="M6 12V7M10 12v6M14 12V5M18 12v4" /><circle cx="6" cy="7" r="1.3" /><circle cx="10" cy="18" r="1.3" /><circle cx="14" cy="5" r="1.3" /><circle cx="18" cy="16" r="1.3" /></>),
  auto: svg(<><path d="M20 12a8 8 0 0 1-13.7 5.6M4 12a8 8 0 0 1 13.7-5.6" /><path d="M17.7 3v3.6h-3.6M6.3 21v-3.6h3.6" /></>),
  candle: svg(<><path d="M12 3v4M12 17v4" /><rect x="8" y="7" width="8" height="10" rx="1" /></>),
};

/** Toggle switch drawn with a button so it works on its own or as the trailing part of a MenuItem. */
export function Switch({ on }: { on: boolean }) {
  return <span className={`sw${on ? ' on' : ''}`} aria-hidden><i /></span>;
}

/**
 * The one menu row used everywhere in the right menu: icon tile, label + optional hint, and an optional
 * trailing control (a Switch, a count, …). `active` highlights it (selected view / turned-on signal).
 */
export function MenuItem({
  icon,
  label,
  hint,
  active,
  onClick,
  trailing,
  role,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  active?: boolean;
  onClick: () => void;
  trailing?: ReactNode;
  role?: 'switch';
}) {
  return (
    <button type="button" className={`mi${active ? ' active' : ''}`} onClick={onClick} role={role}
      aria-checked={role === 'switch' ? !!active : undefined} aria-current={role ? undefined : active ? 'page' : undefined}>
      <span className="mi-icon">{icon}</span>
      <span className="mi-text">
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      {trailing && <span className="mi-trail">{trailing}</span>}
    </button>
  );
}

/** Titled group of menu items. */
export function MenuSection({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="ms">
      <h3 className="ms-title">{title}{extra && <span className="ms-extra">{extra}</span>}</h3>
      <div className="ms-body">{children}</div>
    </section>
  );
}
