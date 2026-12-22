import type { z } from 'zod';
import { parseResponse } from '../lib/schemas/common';
import type { OrderInput } from '../lib/schemas/paper';
import { accountResponseSchema, orderResponseSchema, squareOffResponseSchema } from '../lib/schemas/paper';
import { fetchService, type FetchResult } from './fetchService';

const checked = <S extends z.ZodType>(schema: S, r: FetchResult<unknown>): FetchResult<z.output<S>> => ({
  ...r,
  data: parseResponse(schema, r.data),
});

export const paperService = {
  async getAccount() {
    return checked(accountResponseSchema, await fetchService.get('/api/paper/account'));
  },
  async resetAccount() {
    return checked(accountResponseSchema, await fetchService.delete('/api/paper/account'));
  },
  async placeOrder(payload: OrderInput) {
    return checked(orderResponseSchema, await fetchService.post('/api/paper/orders', payload));
  },
  async squareOff(payload: { prices: Record<string, number>; dayCloses: Record<string, Record<number, number>> }) {
    return checked(squareOffResponseSchema, await fetchService.post('/api/paper/squareoff', payload));
  },
};
