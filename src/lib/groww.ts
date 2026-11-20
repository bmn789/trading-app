import axios, { AxiosError, type AxiosInstance, type AxiosRequestConfig } from 'axios';

// Browser calls go through a proxy path (Vite dev proxy / Vercel rewrite) to avoid CORS.
const BASE_URL: string = (import.meta.env?.PUBLIC_GROWW_BASE_URL as string | undefined) ?? '/groww-api';

// Max days per request for each candle interval (Groww backtesting docs).
export const MAX_DAYS: Record<string, number> = {
  '1minute': 30, '2minute': 30, '3minute': 30, '5minute': 30,
  '10minute': 90, '15minute': 90, '30minute': 90,
  '1hour': 180, '4hour': 180, '1day': 180, '1week': 180, '1month': 180,
};

const DAY_MS = 24 * 60 * 60 * 1000;

export interface Candle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  openInterest: number | null;
}

export interface CandleQuery {
  exchange: string;
  segment: string;
  growwSymbol: string;
  interval: string;
  /** Wall-clock IST times, carried in a Date as if they were UTC. */
  start: Date;
  end: Date;
}

export class GrowwError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const fmt = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Single entry point for every Groww HTTP call; maps failures to GrowwError. */
async function call(client: AxiosInstance, config: AxiosRequestConfig): Promise<any> {
  try {
    const res = await client.request(config);
    if (res.data?.status === 'FAILURE') throw toError(config.url ?? '', res.status, res.data);
    return res.data;
  } catch (e) {
    if (e instanceof GrowwError) throw e;
    if (e instanceof AxiosError) {
      const data = e.response?.data;
      throw toError(config.url ?? '', e.response?.status ?? 0, data, e.message);
    }
    throw e;
  }
}

function toError(path: string, status: number, data: any, fallback = 'empty response'): GrowwError {
  // Groww error bodies vary: {error:{code,message}}, {errorCode,errorMessage:{message}}, {message}, or non-JSON.
  const json = typeof data === 'object' && data ? data : null;
  const e = json?.error;
  const detail =
    e?.errorMessage ? String(e.errorMessage) :
    (e?.code || e?.message) ? `${e.code ?? ''}: ${e.message ?? ''}` :
    json?.errorMessage?.message ?? json?.message ??
    (typeof data === 'string' && data.trim() ? data.trim().slice(0, 300) : fallback);
  return new GrowwError(`Groww API ${status} ${path} -> ${detail}`, status);
}

export class Groww {
  private client: AxiosInstance;

  constructor(token: string) {
    if (!token) throw new GrowwError('Missing access token', 401);
    this.client = axios.create({
      baseURL: BASE_URL,
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'X-API-VERSION': '1.0' },
    });
  }

  /** Mint a fresh access token from API key + secret (checksum flow). */
  static async refreshToken(apiKey: string, apiSecret: string): Promise<string> {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const checksum = await sha256Hex(apiSecret + timestamp);
    const client = axios.create({ baseURL: BASE_URL, headers: { Accept: 'application/json' } });
    const json = await call(client, {
      url: '/v1/token/api/access',
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      data: { key_type: 'approval', checksum, timestamp },
    });
    return json.token;
  }

  /** Generate a token and return an initialised instance. */
  static async init(apiKey: string, apiSecret: string): Promise<Groww> {
    return new Groww(await Groww.refreshToken(apiKey, apiSecret));
  }

  /**
   * Fetch candles for a range, splitting it into chunks that respect the
   * per-interval maximum range, then merging and de-duplicating.
   */
  async getHistoricalCandles(q: CandleQuery): Promise<Candle[]> {
    const days = MAX_DAYS[q.interval];
    if (!days) throw new GrowwError(`Invalid interval; use one of ${Object.keys(MAX_DAYS).join(', ')}`, 400);
    const maxMs = days * DAY_MS;
    const rows: Candle[] = [];
    for (let from = q.start.getTime(); from < q.end.getTime(); from += maxMs) {
      const to = Math.min(from + maxMs, q.end.getTime());
      const json = await call(this.client, {
        url: '/v1/historical/candles',
        method: 'GET',
        params: {
          exchange: q.exchange,
          segment: q.segment,
          groww_symbol: q.growwSymbol,
          start_time: fmt(new Date(from)),
          end_time: fmt(new Date(to)),
          candle_interval: q.interval,
        },
      });
      for (const c of json.payload?.candles ?? []) {
        rows.push({ time: c[0], open: c[1], high: c[2], low: c[3], close: c[4], volume: c[5], openInterest: c[6] ?? null });
      }
      await sleep(150); // stay well under rate limits
    }
    const seen = new Set<string>();
    return rows.filter((r) => (seen.has(r.time) ? false : (seen.add(r.time), true)));
  }
}
