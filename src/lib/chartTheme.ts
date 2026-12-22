/**
 * Colours for the lightweight-charts canvas. The canvas can't use CSS variables, so the theme tokens from
 * styles/stocks.css (light / dark) are read once and again whenever the colour scheme changes.
 */
export type ChartColors = {
  surface: string;
  ink: string;
  muted: string;
  grid: string;
  up: string;
  down: string;
  line: string;
};

const FALLBACK: ChartColors = { surface: '#ffffff', ink: '#1a1d23', muted: '#4a5160', grid: '#eceff4', up: '#067647', down: '#b42318', line: '#2563eb' };

export function readColors(): ChartColors {
  if (typeof document === 'undefined') return FALLBACK;
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fb: string) => cs.getPropertyValue(name).trim() || fb;
  return {
    surface: v('--surface', FALLBACK.surface),
    ink: v('--ink', FALLBACK.ink),
    muted: v('--ink-2', FALLBACK.muted),
    grid: v('--grid', FALLBACK.grid),
    up: v('--up', FALLBACK.up),
    down: v('--down', FALLBACK.down),
    line: v('--line', FALLBACK.line),
  };
}

/** Calls `onChange` when the OS switches between light and dark. Returns the unsubscribe function. */
export function watchColorScheme(onChange: () => void): () => void {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

/** `#rrggbb` + alpha → `rgba(...)` (the canvas can't mix colours itself). Anything else is returned unchanged. */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
