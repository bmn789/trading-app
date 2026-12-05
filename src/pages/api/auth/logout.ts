import type { APIRoute } from 'astro';
import { destroySession, json } from '../../../lib/server/auth';

export const prerender = false;

export const POST: APIRoute = async ({ cookies }) => {
  try {
    await destroySession(cookies);
  } catch { /* the cookie is cleared regardless */ }
  return json({ ok: true });
};
