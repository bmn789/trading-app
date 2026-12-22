import type { Paper } from '../lib/paperCore';
import { fetchService } from './fetchService';

export type OrderResponse = { ok?: boolean; error?: string; account?: Paper };

export const paperService = {
  getAccount: () => fetchService.get<{ account?: Paper }>('/api/paper/account'),
  resetAccount: () => fetchService.delete<{ account?: Paper }>('/api/paper/account'),
  placeOrder: (payload: Record<string, unknown>) => fetchService.post<OrderResponse>('/api/paper/orders', payload),
  squareOff: (payload: { prices: Record<string, number>; dayCloses: Record<string, Record<number, number>> }) =>
    fetchService.post<{ account?: Paper; changed?: boolean }>('/api/paper/squareoff', payload),
};
