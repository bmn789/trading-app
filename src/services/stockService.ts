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

/**
 * One window of candles for one scrip, ascending by time. Throws IndStockError on failure.
 *
 * A contract that has never traded (e.g. a far-month option) comes back as HTTP 200 with `data: {}` and the reason in
 * `errors[scrip]`. That is an empty window, so it returns [] - unless `failOnNoData` is set, for the first window of a
 * chart, where the reason is worth showing instead of an empty chart.
 */
async function getCandles(q: HistoricalQuery, opts: { failOnNoData?: boolean } = {}): Promise<Candle[]> {
  const { status, data } = await historical(q);
  if (status < 200 || status >= 300) {
    throw new IndStockError(`${status} ${data?.message ?? ''} ${data?.debug_info ?? ''}`.trim(), status);
  }
  const parsed = historyResponseSchema.safeParse(data);
  if (!parsed.success) {
    // say which field failed (e.g. "data.NFO_1.candles.7.c: expected number, received null") so the cause is visible
    const i = parsed.error.issues[0];
    throw new IndStockError(`Unexpected response from the price service for ${q.scrip} (${i?.path.join('.') || 'body'}: ${i?.message ?? 'invalid'})`, 502);
  }
  const candles = [...(parsed.data.data?.[q.scrip]?.candles ?? [])].sort((a, b) => a.ts - b.ts);
  if (!candles.length && opts.failOnNoData) {
    const reason = data?.errors?.[q.scrip]?.message;
    if (reason) throw new IndStockError(reason, 404);
  }
  return candles;
}

/** Browser side of INDstocks: calls our own /api/stocks/history, so the access token never leaves the server. */
export const stockService = { historical, getCandles };
