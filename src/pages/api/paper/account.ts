import type { APIRoute } from 'astro';
import { json, requireUser } from '../../../lib/server/auth';
import { getAccount } from '../../../lib/server/paperService';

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
