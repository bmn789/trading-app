import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * Small per-browser UI preferences (where a floating toolbar was dragged to, whether the right menu is open).
 * They live in localStorage through zustand's `persist`, and are NOT part of the account / chart state in the
 * database. Values written by the earlier hand-rolled localStorage code are picked up the first time.
 */

const storage = createJSONStorage(() => localStorage);

const readJson = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};

// ---- floating toolbar positions ---------------------------------------------------------------------------------

export type Off = { x: number; y: number };
const LEGACY_POS = 'stocks.toolpos.';

function legacyPositions(): Record<string, Off> {
  const out: Record<string, Off> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(LEGACY_POS)) continue;
      const v = readJson(k) as Partial<Off> | null;
      if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) out[k.slice(LEGACY_POS.length)] = { x: v.x!, y: v.y! };
    }
  } catch { /* storage unavailable */ }
  return out;
}

type ToolPosState = { pos: Record<string, Off>; setPos: (id: string, off: Off) => void };

export const useToolPos = create<ToolPosState>()(
  persist(
    (set) => ({
      pos: legacyPositions(),
      setPos: (id, off) => set((s) => ({ pos: { ...s.pos, [id]: off } })),
    }),
    { name: 'stocks.toolpos.v2', storage, partialize: (s) => ({ pos: s.pos }) },
  ),
);

// ---- right menu -------------------------------------------------------------------------------------------------

export type MenuTab = 'trade' | 'charts' | 'signals' | 'auto';
const isTab = (t: unknown): t is MenuTab => t === 'trade' || t === 'charts' || t === 'signals' || t === 'auto';

// On phones the panel is a sheet over the chart, so it starts collapsed.
const isMobile = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;

function legacyMenu(): { open: boolean; tab: MenuTab } | null {
  const v = readJson('rightmenu.v1') as { open?: unknown; tab?: unknown } | null;
  return v && typeof v.open === 'boolean' && isTab(v.tab) ? { open: v.open, tab: v.tab } : null;
}

type MenuState = { open: boolean; tab: MenuTab; setMenu: (next: { open: boolean; tab: MenuTab }) => void };

export const useRightMenu = create<MenuState>()(
  persist(
    (set) => {
      const start = legacyMenu();
      return {
        open: isMobile() ? false : (start?.open ?? true),
        tab: start?.tab ?? 'trade',
        setMenu: (next) => set(next),
      };
    },
    {
      name: 'rightmenu.v2',
      storage,
      partialize: (s) => ({ open: s.open, tab: s.tab }),
      merge: (saved, current) => {
        const p = saved as Partial<MenuState> | undefined;
        return {
          ...current,
          ...(p && typeof p.open === 'boolean' && isTab(p.tab) ? { open: isMobile() ? false : p.open, tab: p.tab } : {}),
        };
      },
    },
  ),
);
