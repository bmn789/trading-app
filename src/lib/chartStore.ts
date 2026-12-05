import { defaultChart, type SavedChart } from './chartValidate';

export { INTERVALS } from './chartValidate';
export type { Drawing, Pt, SavedChart, Tool } from './chartValidate';

/**
 * The saved chart setup lives in MongoDB (GET/PUT /api/charts/state). Call `initChartState()` once before
 * rendering anything that reads it; after that `loadChartState()` is a synchronous read of the in-memory copy
 * and `saveChartState()` updates it and sends the change to the server (debounced).
 */
let state: SavedChart | null = null;
let init: Promise<SavedChart> | null = null;
let pending: Partial<SavedChart> = {};
let timer: ReturnType<typeof setTimeout> | undefined;
const SAVE_DELAY = 500;

const request = (body: string, keepalive = false) =>
  fetch('/api/charts/state', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body, keepalive,
  });

/** Loads the state from the server (once). Falls back to defaults if the request fails. */
export function initChartState(): Promise<SavedChart> {
  return (init ??= fetch('/api/charts/state', { credentials: 'same-origin' })
    .then(async (res) => {
      if (res.status === 401) { location.href = '/login'; return defaultChart(); }
      const body = (await res.json()) as { state?: SavedChart };
      return (state = body.state ? { ...defaultChart(), ...body.state } : defaultChart());
    })
    .catch(() => (state = defaultChart())));
}

export const loadChartState = (): SavedChart => state ?? defaultChart();

function flush(keepalive = false) {
  clearTimeout(timer);
  timer = undefined;
  const patch = pending;
  if (!Object.keys(patch).length) return;
  pending = {};
  request(JSON.stringify(patch), keepalive).catch(() => { pending = { ...patch, ...pending }; });
}

/** Merges `patch` into the saved state. */
export function saveChartState(patch: Partial<SavedChart>) {
  state = { ...loadChartState(), ...patch };
  pending = { ...pending, ...patch };
  clearTimeout(timer);
  timer = setTimeout(() => flush(), SAVE_DELAY);
}

if (typeof window !== 'undefined') {
  // Don't lose the last change when the tab is closed or the user navigates away.
  window.addEventListener('pagehide', () => flush(true));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); });
}
