/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{astro,html,js,jsx,ts,tsx}'],
  // Light/dark is switched by the OS (prefers-color-scheme): the colours below point at CSS variables
  // that src/styles/stocks.css redefines for dark mode, so every utility is themed automatically.
  theme: {
    extend: {
      colors: {
        canvas: 'var(--bg)',
        surface: 'var(--surface)',
        ink: 'var(--ink)',
        muted: 'var(--ink-2)',
        accent: 'var(--line)',
        edge: 'var(--border)',
        up: 'var(--up)',
        down: 'var(--down)',
        grid: 'var(--grid)',
        ok: 'var(--ok)',
        err: 'var(--err)',
        'err-bg': 'var(--err-bg)',
        'pill-ink': 'var(--pill-ink)',
      },
      borderColor: { DEFAULT: 'var(--border)' },
    },
  },
  plugins: [],
}
