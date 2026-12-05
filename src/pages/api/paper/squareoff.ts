import type { APIRoute } from 'astro';
import { json, readJson, requireUser } from '../../../lib/server/auth';
import { squareOffDue } from '../../../lib/paperCore';
import { mutateAccount } from '../../../lib/server/paperService';

export const prerender = false;

const isPriceMap = (v: unknown): v is Record<string, number> =>
  !!v && typeof v === 'object' && Object.values(v).every((n) => typeof n === 'number' && Number.isFinite(n));

/** Body: { prices: {code: ltp}, dayCloses: {code: {istDay: close}} }. Closes intraday shorts that are due. */
export const POST: APIRoute = async (ctx) => {
  const u = await requireUser(ctx);
  if (u instanceof Response) return u;
  const b = await readJson(ctx.request);
  const prices = b?.prices;
  const dayCloses = b?.dayCloses ?? {};
  if (!isPriceMap(prices) || !dayCloses || typeof dayCloses !== 'object' || !Object.values(dayCloses).every(isPriceMap)) {
    return json({ message: 'Invalid prices' }, 400);
  }
  try {
    const r = await mutateAccount(u.id, (p) => squareOffDue(p, prices, dayCloses as Record<string, Record<number, number>>));
    return json({ account: r.account, changed: r.ok && r.changed });
  } catch (e) {
    return json({ message: (e as Error).message }, 500);
  }
};
