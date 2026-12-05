import type { APIRoute } from 'astro';
import { getUser, json } from '../../../lib/server/auth';

export const prerender = false;

export const GET: APIRoute = async ({ cookies }) => {
  try {
    const u = await getUser(cookies);
    return u ? json({ user: { name: u.name, email: u.email, phone: u.phone } }) : json({ message: 'Not signed in' }, 401);
  } catch (e) {
    return json({ message: (e as Error).message }, 500);
  }
};
