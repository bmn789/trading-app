import type { APIRoute } from 'astro';
import { IndStockApi } from '../../../lib/indStockApi';
import { getSecret } from 'astro:env/server';
import { firstMessage } from '../../../lib/schemas/common';
import { historyQuerySchema } from '../../../lib/schemas/stocks';

// Same-origin proxy for INDstocks historical data (the API blocks direct browser calls via CORS).
// The access token comes from the INDTOKEN env var and never reaches the browser.
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const GET: APIRoute = async ({ url }) => {
  const token = getSecret('INDTOKEN');
  if (!token) return json({ message: 'INDTOKEN is not set on the server (.env)' }, 500);

  const q = historyQuerySchema.safeParse({
    interval: url.searchParams.get('interval') ?? '',
    'scrip-codes': url.searchParams.get('scrip-codes') ?? '',
    start_time: url.searchParams.get('start_time') ?? '',
    end_time: url.searchParams.get('end_time') ?? '',
  });
  if (!q.success) return json({ message: firstMessage(q.error) }, 400);
  const { interval, 'scrip-codes': scrip, start_time: start, end_time: end } = q.data;

  try {
    const api = IndStockApi.init(token);
    const res = await api.historical({ scrip, interval, start, end });
    return json(res.data, res.status);
  } catch (e) {
    return json({ message: `Upstream request failed: ${(e as Error).message}` }, 502);
  }
};
