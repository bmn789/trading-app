import type { ReactNode } from 'react';
import type { Tool } from '../lib/chartValidate';

/** TradingView-style vertical toolbar docked on the left edge of the chart. */

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);

const ICON = {
  cursor: <Icon><path d="M6 3.5l12 7-5.2 1.3L10.5 17z" /></Icon>,
  h: <Icon><path d="M3 12h18" /><circle cx="12" cy="12" r="2.2" /></Icon>,
  line2: <Icon><path d="M5 18L19 6" /><circle cx="5" cy="18" r="2" /><circle cx="19" cy="6" r="2" /></Icon>,
  line3: <Icon><path d="M4.5 17.5L11 7l8.5 9" /><circle cx="4.5" cy="17.5" r="1.8" /><circle cx="11" cy="7" r="1.8" /><circle cx="19.5" cy="16" r="1.8" /></Icon>,
  trash: <Icon><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9L17.5 7M10 11v5M14 11v5" /></Icon>,
  clear: <Icon><path d="M4 6.5h13M8.5 6.5V4h4v2.5M5.5 6.5l.9 11.5h7.2" /><path d="M15 14l5 5M20 14l-5 5" /></Icon>,
  eye: <Icon><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></Icon>,
  eyeOff: <Icon><path d="M3 3l18 18M10 5.7c.6-.1 1.3-.2 2-.2 6 0 9.5 6.5 9.5 6.5s-1 1.9-2.9 3.6M6.4 7.3C3.9 9 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.5 0 2.8-.4 4-.9" /></Icon>,
};

const TOOLS: { id: Tool; icon: ReactNode; tip: string }[] = [
  { id: 'h', icon: ICON.h, tip: 'Horizontal line · 1 click' },
  { id: 'line2', icon: ICON.line2, tip: 'Trend line · 2 clicks' },
  { id: 'line3', icon: ICON.line3, tip: '3-point line · 3 clicks' },
];

export default function DrawingToolbar({
  tool,
  onTool,
  disabled,
  canDelete,
  onDelete,
  count,
  onClear,
  hidden,
  onToggleHidden,
}: {
  tool: Tool | null;
  onTool: (t: Tool | null) => void;
  disabled: boolean;
  canDelete: boolean; // a drawing is selected
  onDelete: () => void;
  count: number; // drawings on this stock
  onClear: () => void;
  hidden: boolean;
  onToggleHidden: () => void;
}) {
  return (
    <div className="dt-bar" role="toolbar" aria-label="Drawing tools" aria-orientation="vertical">
      <button type="button" className={`dt-btn${!tool ? ' on' : ''}`} data-tip="Cursor · Esc" aria-label="Cursor" aria-pressed={!tool}
        disabled={disabled} onClick={() => onTool(null)}>{ICON.cursor}</button>
      <div className="dt-sep" />
      {TOOLS.map((t) => (
        <button key={t.id} type="button" className={`dt-btn${tool === t.id ? ' on' : ''}`} data-tip={t.tip} aria-label={t.tip}
          aria-pressed={tool === t.id} disabled={disabled} onClick={() => onTool(tool === t.id ? null : t.id)}>{t.icon}</button>
      ))}
      <div className="dt-sep" />
      <button type="button" className="dt-btn" data-tip="Delete selected · Del" aria-label="Delete selected drawing"
        disabled={!canDelete} onClick={onDelete}>{ICON.trash}</button>
      <button type="button" className="dt-btn" data-tip="Remove all drawings on this stock" aria-label="Remove all drawings"
        disabled={!count} onClick={onClear}>{ICON.clear}</button>
      <button type="button" className={`dt-btn${hidden ? ' on' : ''}`} data-tip={hidden ? 'Show drawings' : 'Hide drawings'}
        aria-label={hidden ? 'Show drawings' : 'Hide drawings'} aria-pressed={hidden} disabled={!count}
        onClick={onToggleHidden}>{hidden ? ICON.eyeOff : ICON.eye}</button>
    </div>
  );
}
