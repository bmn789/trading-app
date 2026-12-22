import { create } from 'zustand';
import { defaultChart, type SavedChart } from './chartValidate';
import { chartService } from '../services/chartService';

export { INTERVALS } from './chartValidate';
export type { Drawing, Pt, SavedChart, Tool } from './chartValidate';

/**
 * The saved chart setup lives in MongoDB (GET/PUT /api/charts/state). Call `initChartState()` once before
 * rendering anything that reads it; after that `loadChartState()` is a synchronous read of the in-memory copy
 * and `saveChartState()` updates it and sends the change to the server (debounced).
 */
// null until `initChartState()` has finished; `loadChartState()` then reads it synchronously.
const store = create<{ state: SavedChart | null }>(() => ({ state: null }));
const setState = (state: SavedChart) => { store.setState({ state }); return state; };
let init: Promise<SavedChart> | null = null;
let pending: Partial<SavedChart> = {};
let timer: ReturnType<typeof setTimeout> | undefined;
const SAVE_DELAY = 500;

/** Loads the state from the server (once). Falls back to defaults if the request fails. */
export function initChartState(): Promise<SavedChart> {
  return (init ??= chartService.getState()
    .then(({ status, state: saved }) => {
      if (status === 401) return defaultChart(); // chartService has already sent the user to /login
      return setState(saved ? { ...defaultChart(), ...saved } : defaultChart());
    })
    .catch(() => setState(defaultChart())));
}

export const loadChartState = (): SavedChart => store.getState().state ?? defaultChart();

function flush(keepalive = false) {
  clearTimeout(timer);
  timer = undefined;
  const patch = pending;
  if (!Object.keys(patch).length) return;
  pending = {};
  chartService.saveState(patch, keepalive).catch(() => { pending = { ...patch, ...pending }; });
}

/** Merges `patch` into the saved state. */
export function saveChartState(patch: Partial<SavedChart>) {
  setState({ ...loadChartState(), ...patch });
  pending = { ...pending, ...patch };
  clearTimeout(timer);
  timer = setTimeout(() => flush(), SAVE_DELAY);
}

if (typeof window !== 'undefined') {
  // Don't lose the last change when the tab is closed or the user navigates away.
  window.addEventListener('pagehide', () => flush(true));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); });
}
