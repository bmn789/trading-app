import { fetchService } from '../services/fetchService';

export type Candle = { ts: number; o: number; h: number; l: number; c: number; v: number };

export type HistoricalQuery = {
  scrip: string; // e.g. NSE_3045
  interval: string; // e.g. 1minute, 1day
  start: number; // epoch ms, inclusive
  end: number; // epoch ms, exclusive
};

export class IndStockError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const BASE_URL = 'https://api.indstocks.com';

/**
 * Server-side client for api.indstocks.com (needs the INDTOKEN access token, which never reaches the browser).
 * The browser uses `stockService` instead, which goes through our own /api/stocks/history route.
 *
 * Behind a TLS-inspecting corporate proxy run Node with `--use-system-ca` (the dev script does) so its CA is trusted.
 */
export class IndStockApi {
  private constructor(private token: string) {}

  static init(token: string): IndStockApi {
    if (!token) throw new IndStockError('Missing INDTOKEN', 500);
    return new IndStockApi(token);
  }

  /** Raw call: returns the upstream status and body untouched. */
  async historical(q: HistoricalQuery): Promise<{ status: number; data: any }> {
    const res = await fetchService.get(`${BASE_URL}/market/historical/${q.interval}`, {
      query: { 'scrip-codes': q.scrip, start_time: q.start, end_time: q.end },
      headers: { Authorization: this.token }, // INDstocks takes the raw token, no "Bearer"
      redirectOn401: false,
    });
    return { status: res.status, data: res.data };
  }
}
