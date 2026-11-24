import axios, { type AxiosInstance } from 'axios';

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
const PROXY_PATH = '/api/stocks/history';

/**
 * Single entry point for INDstocks calls.
 *  - `IndStockApi.init(token)`  → server side, talks to api.indstocks.com directly.
 *  - `IndStockApi.proxy()`      → browser side, talks to our same-origin /api/stocks/history
 *                                  (the token never leaves the server).
 * Both expose the same methods.
 */
export class IndStockApi {
  private constructor(
    private http: AxiosInstance,
    private mode: 'direct' | 'proxy',
  ) {}

  /** Server: init with the access token (INDTOKEN). `httpsAgent` is optional (e.g. dev TLS workaround). */
  static init(token: string, opts: { httpsAgent?: unknown } = {}): IndStockApi {
    if (!token) throw new IndStockError('Missing INDTOKEN', 500);
    return new IndStockApi(
      axios.create({
        baseURL: BASE_URL,
        headers: { Authorization: token }, // INDstocks takes the raw token, no "Bearer"
        httpsAgent: opts.httpsAgent,
        validateStatus: () => true, // callers get the real status/body
      }),
      'direct',
    );
  }

  /** Browser: call through our own API route. */
  static proxy(): IndStockApi {
    return new IndStockApi(axios.create({ validateStatus: () => true }), 'proxy');
  }

  /** Raw call: returns the upstream status and body untouched. */
  async historical(q: HistoricalQuery): Promise<{ status: number; data: any }> {
    const params = { 'scrip-codes': q.scrip, start_time: q.start, end_time: q.end };
    const res =
      this.mode === 'direct'
        ? await this.http.get(`/market/historical/${q.interval}`, { params })
        : await this.http.get(PROXY_PATH, { params: { ...params, interval: q.interval } });
    return { status: res.status, data: res.data };
  }

  /** One window of candles for one scrip, ascending by time. Throws IndStockError on failure. */
  async getCandles(q: HistoricalQuery): Promise<Candle[]> {
    const { status, data } = await this.historical(q);
    if (status < 200 || status >= 300) {
      throw new IndStockError(`${status} ${data?.message ?? ''} ${data?.debug_info ?? ''}`.trim(), status);
    }
    const candles = (data?.data?.[q.scrip]?.candles ?? []) as Candle[];
    return [...candles].sort((a, b) => a.ts - b.ts);
  }
}
