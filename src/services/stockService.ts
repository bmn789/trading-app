import type { Candle, HistoricalQuery } from '../lib/indStockApi';
import { IndStockError } from '../lib/indStockApi';
import { historyResponseSchema } from '../lib/schemas/stocks';
import { fetchService } from './fetchService';

/** Raw call: returns the status and body untouched. */
async function historical(q: HistoricalQuery): Promise<{ status: number; data: any }> {
  const r = await fetchService.get('/api/stocks/history', {
    query: { 'scrip-codes': q.scrip, start_time: q.start, end_time: q.end, interval: q.interval },
    redirectOn401: false,
  });
  return { status: r.status, data: r.data };
}

/** One window of candles for one scrip, ascending by time. Throws IndStockError on failure. */
async function getCandles(q: HistoricalQuery): Promise<Candle[]> {
  const { status, data } = await historical(q);
  if (status < 200 || status >= 300) {
    throw new IndStockError(`${status} ${data?.message ?? ''} ${data?.debug_info ?? ''}`.trim(), status);
  }
  const parsed = historyResponseSchema.safeParse(data);
  if (!parsed.success) throw new IndStockError('Unexpected response from the price service', 502);
  return [...(parsed.data.data?.[q.scrip]?.candles ?? [])].sort((a, b) => a.ts - b.ts);
}

/** Browser side of INDstocks: calls our own /api/stocks/history, so the access token never leaves the server. */
export const stockService = { historical, getCandles };
