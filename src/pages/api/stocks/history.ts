import type { APIRoute } from 'astro';
import https from 'node:https';
import { IndStockApi } from '../../../lib/indStockApi';
import { getSecret } from 'astro:env/server';

// Same-origin proxy for INDstocks historical data (the API blocks direct browser calls via CORS).
// The access token comes from the INDTOKEN env var and never reaches the browser.
const INTERVAL = /^(1|2|3|4|5|10|15|30|60|120|180|240)minute$|^1(day|week|month)$/;

// SELF_SIGNED_CERT_IN_CHAIN fix: a corporate proxy re-signs TLS traffic with its own CA, which Node
// doesn't trust. In dev only, skip verification for this client (scoped, not process-wide).
// In production keep verification on; for a proper fix set NODE_EXTRA_CA_CERTS to the corporate CA file.
const httpsAgent = import.meta.env.DEV ? new https.Agent({ rejectUnauthorized: false }) : undefined;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const GET: APIRoute = async ({ url }) => {
  const token = getSecret("INDTOKEN")
  const interval = url.searchParams.get('interval') ?? '';
  const scrip = url.searchParams.get('scrip-codes') ?? '';
  const start = url.searchParams.get('start_time') ?? '';
  const end = url.searchParams.get('end_time') ?? '';

  if (!token) return json({ message: 'INDTOKEN is not set on the server (.env)' }, 500);
  if (!INTERVAL.test(interval)) return json({ message: 'Invalid interval' }, 400);
  if (!/^[A-Z0-9_,]+$/i.test(scrip)) return json({ message: 'Invalid scrip-codes' }, 400);
  if (!/^\d+$/.test(start) || !/^\d+$/.test(end)) return json({ message: 'Invalid start_time/end_time' }, 400);

  try {
    const api = IndStockApi.init(token, { httpsAgent });
    const res = await api.historical({ scrip, interval, start: Number(start), end: Number(end) });
    return json(res.data, res.status);
  } catch (e) {
    return json({ message: `Upstream request failed: ${(e as Error).message}` }, 502);
  }
};
