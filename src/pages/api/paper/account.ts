import type { APIRoute } from 'astro';
import { json, requireUser } from '../../../lib/server/auth';
import { getAccount, resetAccount } from '../../../lib/server/paperService';

export const prerender = false;

export const GET: APIRoute = async (ctx) => {
  const u = await requireUser(ctx);
  if (u instanceof Response) return u;
  try {
    return json({ account: await getAccount(u.id) });
  } catch (e) {
    return json({ message: (e as Error).message }, 500);
  }
};

/** Resets the account to the starting cash (clears positions and trades). */
export const DELETE: APIRoute = async (ctx) => {
  const u = await requireUser(ctx);
  if (u instanceof Response) return u;
  try {
    return json({ account: await resetAccount(u.id) });
  } catch (e) {
    return json({ message: (e as Error).message }, 500);
  }
};
