import type { APIRoute } from 'astro';
import { json, readJson, requireUser } from '../../../lib/server/auth';
import { squareOffSchema } from '../../../lib/schemas/paper';
import { squareOffDue } from '../../../lib/paperCore';
import { mutateAccount } from '../../../lib/server/paperService';

export const prerender = false;

/** Body: { prices: {code: ltp}, dayCloses: {code: {istDay: close}} }. Closes intraday shorts that are due. */
export const POST: APIRoute = async (ctx) => {
  const u = await requireUser(ctx);
  if (u instanceof Response) return u;
  const parsed = squareOffSchema.safeParse(await readJson(ctx.request));
  if (!parsed.success) return json({ message: 'Invalid prices' }, 400);
  const { prices, dayCloses } = parsed.data;
  try {
    const r = await mutateAccount(u.id, (p) => squareOffDue(p, prices, dayCloses));
    return json({ account: r.account, changed: r.ok && r.changed });
  } catch (e) {
    return json({ message: (e as Error).message }, 500);
  }
};
