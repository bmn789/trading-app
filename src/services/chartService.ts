import type { SavedChart } from '../lib/chartValidate';
import { fetchService } from './fetchService';

export const chartService = {
  /** Saved chart setup (null when none is saved yet). A 401 sends the user to /login. */
  async getState(): Promise<{ status: number; state: Partial<SavedChart> | null }> {
    const r = await fetchService.get<{ state?: Partial<SavedChart> }>('/api/charts/state');
    return { status: r.status, state: r.data.state ?? null };
  },
  saveState: (patch: Partial<SavedChart>, keepalive = false) =>
    fetchService.put('/api/charts/state', patch, { keepalive }),
};
